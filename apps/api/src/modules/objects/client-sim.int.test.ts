import type { ObjectListItem, SimCard, SubscriberListItem } from "@gps_crm/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbClient } from "../../core/db/client.js";
import { connectTestAppDatabase, connectTestDatabase } from "../../core/db/test-database.js";
import { Prisma } from "../../generated/prisma/client.js";
import {
  createReason,
  MONTH_AGO,
  nextIccid,
  nextImei,
  resetObjects,
  startObjectApi,
  TODAY,
  WEEK_AGO,
  type ObjectApi,
} from "../../test-objects.js";
import { items } from "../../test-references.js";
import { explainClientSimConflict } from "./objects.client-sim.js";

const NUMBER = "+380671234567";
const OTHER_NUMBER = "+380501112233";
const NUMBER_TAKEN = "Цей номер уже в іншої SIM";

// О6 of D96 (objects.md П30): a SIM of the client's own stays out of the register and the stock of SIMs
describe("a SIM of the client on an object", () => {
  const owner: DbClient = connectTestDatabase();
  const db: DbClient = connectTestAppDatabase();
  let client: ObjectApi;

  const withClientSim = (msisdn?: string) => ({ sim: undefined, clientSim: msisdn ? { msisdn } : {} });
  const simCard = async (id: string) => (await client.call("GET", `/sims/${id}`)).json<SimCard>();
  const objects = async (q: string) => items<ObjectListItem>(await client.call("GET", `/objects?q=${q}`));
  const clients = async (q: string) => items<SubscriberListItem>(await client.call("GET", `/subscribers?q=${q}`));
  const replaceSim = (id: string, fields: object) =>
    client.call("POST", `/objects/${id}/replace-sim`, { installedOn: WEEK_AGO, ...fields });

  beforeAll(async () => {
    client = await startObjectApi(db, owner);
  });

  beforeEach(async () => {
    await resetObjects(client, owner);
  });

  afterAll(async () => {
    await client.app.close();
    await db.$disconnect();
    await owner.$disconnect();
  });

  describe("creation", () => {
    it("keeps the SIM of the client and its number on the object, with no record of a SIM", async () => {
      const id = await client.createObject(withClientSim("067 123 45 67"));

      expect(await client.objectCard(id)).toMatchObject({ sim: null, clientSim: { msisdn: NUMBER } });
      expect(await owner.sim.count()).toBe(0);
      const [line] = await client.journal("sim.installed");
      expect(line?.details).toEqual(
        expect.arrayContaining([
          { field: "clientSim", value: true },
          { field: "clientSimMsisdn", value: NUMBER },
          { field: "installedOn", value: MONTH_AGO },
        ]),
      );
    });

    it("takes a SIM of the client without a number", async () => {
      const id = await client.createObject(withClientSim());

      expect(await client.objectCard(id)).toMatchObject({ sim: null, clientSim: { msisdn: null } });
      const [line] = await client.journal("sim.installed");
      expect(line?.details.map(({ field }) => field)).not.toContain("clientSimMsisdn");
    });

    it("wants one SIM, ours or the client's, and keeps a SIM of ours off the client's", async () => {
      for (const fields of [{ sim: undefined }, { clientSim: {} }]) {
        const response = await client.call("POST", "/objects", client.objectForm(fields));
        expect(response.statusCode).toBe(400);
      }
      const ours = await client.createObject();

      expect(await client.objectCard(ours)).toMatchObject({ clientSim: null });
    });
  });

  describe("one number for one SIM, ours or the client's", () => {
    it("refuses a number of a SIM of ours or of another object for a SIM of the client", async () => {
      await client.createObject({ sim: { iccid: nextIccid(), msisdn: NUMBER } });
      await client.createObject(withClientSim(OTHER_NUMBER));

      for (const msisdn of [NUMBER, OTHER_NUMBER]) {
        const response = await client.call("POST", "/objects", client.objectForm(withClientSim(msisdn)));
        expect(response.statusCode).toBe(409);
        expect(response.json()).toMatchObject({
          code: "msisdn_taken",
          fieldErrors: { "clientSim.msisdn": NUMBER_TAKEN },
        });
      }
    });

    it("refuses the number of a SIM of the client for a SIM of ours, registered or typed in a form", async () => {
      await client.createObject(withClientSim(NUMBER));

      const registered = await client.call("POST", "/sims", { iccid: nextIccid(), msisdn: NUMBER });
      const typed = await client.call(
        "POST",
        "/objects",
        client.objectForm({ sim: { iccid: nextIccid(), msisdn: NUMBER } }),
      );

      expect(registered.statusCode).toBe(409);
      expect(registered.json()).toMatchObject({ code: "msisdn_taken", fieldErrors: { msisdn: NUMBER_TAKEN } });
      expect(typed.statusCode).toBe(409);
      expect(typed.json()).toMatchObject({ code: "msisdn_taken", fieldErrors: { "sim.msisdn": NUMBER_TAKEN } });
    });

    // Two people at once: the unique index refuses the second, which gets the words of the check
    it("explains a refusal of the unique index by the number, and leaves any other as it was", async () => {
      await client.createObject(withClientSim(NUMBER));
      const unique = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: Prisma.prismaVersion.client,
      });
      const other = new Error("connection lost");

      await expect(explainClientSimConflict(db, unique, { clientSim: { msisdn: NUMBER } })).rejects.toMatchObject({
        statusCode: 409,
        code: "msisdn_taken",
        fieldErrors: { "clientSim.msisdn": NUMBER_TAKEN },
      });
      await expect(explainClientSimConflict(db, unique, { clientSim: { msisdn: OTHER_NUMBER } })).rejects.toBe(unique);
      await expect(explainClientSimConflict(db, other, { clientSim: { msisdn: NUMBER } })).rejects.toBe(other);
    });

    // The flag, the number and its reverse go together, whoever writes the row
    it("keeps the number of a SIM of the client with its flag and its reverse, in the format of a phone", async () => {
      const id = await client.createObject();
      const update = (data: Prisma.MonitoredObjectUpdateInput) => owner.monitoredObject.update({ where: { id }, data });
      const reversed = [...NUMBER.slice(1)].reverse().join("");
      const refused = [
        { hasClientSim: false, clientSimMsisdn: NUMBER, clientSimMsisdnRev: reversed },
        { hasClientSim: true, clientSimMsisdn: NUMBER, clientSimMsisdnRev: null },
        { hasClientSim: true, clientSimMsisdn: null, clientSimMsisdnRev: reversed },
        { hasClientSim: true, clientSimMsisdn: "0671234567", clientSimMsisdnRev: reversed },
      ];

      for (const data of refused) await expect(update(data)).rejects.toThrow(/objects_client_sim_msisdn/);
      for (const data of [
        { hasClientSim: true, clientSimMsisdn: null, clientSimMsisdnRev: null },
        { hasClientSim: true, clientSimMsisdn: NUMBER, clientSimMsisdnRev: reversed },
        { hasClientSim: false, clientSimMsisdn: null, clientSimMsisdnRev: null },
      ]) {
        await expect(update(data)).resolves.toBeTruthy();
      }
    });
  });

  describe("a replacement of the SIM", () => {
    it("puts a SIM of ours in place of the client's, with a line of what changed", async () => {
      const id = await client.createObject(withClientSim(NUMBER));
      const iccid = nextIccid();

      expect((await replaceSim(id, { sim: { iccid } })).statusCode).toBe(204);

      expect(await client.objectCard(id)).toMatchObject({ sim: { iccid, installedOn: WEEK_AGO }, clientSim: null });
      const [line] = await client.journal("sim.replaced");
      expect(line?.changes).toEqual([
        { field: "iccid", before: null, after: iccid },
        { field: "clientSim", before: true, after: false },
        { field: "clientSimMsisdn", before: NUMBER, after: null },
      ]);
    });

    it("lets a SIM of ours go to the stock for the client's, and the client's take another number", async () => {
      const simId = (await client.call("POST", "/sims", { iccid: nextIccid() })).json<{ id: string }>().id;
      const id = await client.createObject({ sim: { simId } });

      expect((await replaceSim(id, { clientSim: { msisdn: NUMBER } })).statusCode).toBe(204);
      expect(await client.objectCard(id)).toMatchObject({ sim: null, clientSim: { msisdn: NUMBER } });
      expect(await simCard(simId)).toMatchObject({ status: "free" });
      expect((await replaceSim(id, { clientSim: { msisdn: OTHER_NUMBER } })).statusCode).toBe(204);

      expect(await client.objectCard(id)).toMatchObject({ clientSim: { msisdn: OTHER_NUMBER } });
      const [last] = await client.journal("sim.replaced");
      expect(last?.changes).toEqual([{ field: "clientSimMsisdn", before: NUMBER, after: OTHER_NUMBER }]);
    });

    it("lets the object keep its own number", async () => {
      const id = await client.createObject(withClientSim(NUMBER));

      expect((await replaceSim(id, { clientSim: { msisdn: NUMBER } })).statusCode).toBe(204);
      expect(await client.objectCard(id)).toMatchObject({ clientSim: { msisdn: NUMBER } });
    });

    it("lets a SIM of ours take the number of the client's SIM it replaces", async () => {
      const id = await client.createObject(withClientSim(NUMBER));
      const iccid = nextIccid();

      expect((await replaceSim(id, { sim: { iccid, msisdn: NUMBER } })).statusCode).toBe(204);

      expect(await client.objectCard(id)).toMatchObject({ sim: { iccid, msisdn: NUMBER }, clientSim: null });
    });
  });

  describe("a replacement of the tracker", () => {
    const replaceDevice = (id: string, fields: object) =>
      client.call("POST", `/objects/${id}/replace-device`, {
        device: { imei: nextImei() },
        installedOn: WEEK_AGO,
        ...fields,
      });

    it("takes the SIM of the client across to the new tracker", async () => {
      const id = await client.createObject(withClientSim(NUMBER));

      expect((await replaceDevice(id, { moveSim: true })).statusCode).toBe(204);

      expect(await client.objectCard(id)).toMatchObject({ sim: null, clientSim: { msisdn: NUMBER } });
      expect(await client.journal("sim.replaced")).toEqual([]);
    });

    it("puts the client's SIM in place of ours, which goes to the stock", async () => {
      const simId = (await client.call("POST", "/sims", { iccid: nextIccid() })).json<{ id: string }>().id;
      const id = await client.createObject({ sim: { simId } });

      expect((await replaceDevice(id, { moveSim: false, clientSim: {} })).statusCode).toBe(204);

      expect(await client.objectCard(id)).toMatchObject({ sim: null, clientSim: { msisdn: null } });
      expect(await simCard(simId)).toMatchObject({ status: "free" });
    });

    it("puts one of ours in place of the client's, with its number too", async () => {
      const id = await client.createObject(withClientSim(NUMBER));
      const iccid = nextIccid();

      expect((await replaceDevice(id, { moveSim: false, sim: { iccid, msisdn: NUMBER } })).statusCode).toBe(204);

      expect(await client.objectCard(id)).toMatchObject({ sim: { iccid, msisdn: NUMBER }, clientSim: null });
    });
  });

  it("lets the SIM of the client go with the object to the archive, and its number with it", async () => {
    const id = await client.createObject(withClientSim(NUMBER));
    const reasonId = await createReason(client);
    await client.call("POST", `/objects/${id}/status`, { status: "disconnected", validFrom: TODAY, reasonId });

    expect((await client.call("POST", `/objects/${id}/archive`, {})).statusCode).toBe(204);

    expect(await client.objectCard(id)).toMatchObject({ clientSim: null });
    expect(await client.createObject(withClientSim(NUMBER))).toBeTruthy();
  });

  it("finds the object and its client by the number of the SIM of the client, by the last digits too", async () => {
    const id = await client.createObject({ name: "Тягач", ...withClientSim(NUMBER) });
    await client.createObject({ name: "Інший" });

    expect((await objects(NUMBER.slice(-7))).map((row) => row.id)).toEqual([id]);
    expect((await objects(encodeURIComponent(NUMBER))).map((row) => row.id)).toEqual([id]);
    expect((await clients(NUMBER.slice(-7))).map((row) => row.id)).toEqual([client.subscriberId]);
  });
});
