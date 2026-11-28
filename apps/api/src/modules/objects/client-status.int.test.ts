import { dateText, type ObjectCard, type SubscriberCard } from "@gps_crm/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ALL_RECORDS } from "../../core/access/access.js";
import { SYSTEM_ACTOR } from "../../core/activity/activity.repository.js";
import { createStatementLog, type DbClient } from "../../core/db/client.js";
import { connectTestAppDatabase, connectTestDatabase, testAppDatabaseUrl } from "../../core/db/test-database.js";
import {
  createReason,
  MONTH_AGO,
  resetObjects,
  setScope,
  startObjectApi,
  TODAY,
  WEEK_AGO,
  YESTERDAY,
  type ObjectApi,
} from "../../test-objects.js";
import { withoutPermission } from "../../test-references.js";
import { changeClientObjectsStatus } from "./objects.client-status.service.js";

const CONTEXT = { actor: SYSTEM_ACTOR, ip: null, requestId: null };
const FEW = 2;
const MORE = 6;

// К11 (D93, objects.md П27)
describe("all the objects of a client at once", () => {
  const owner: DbClient = connectTestDatabase();
  const db: DbClient = connectTestAppDatabase();
  let client: ObjectApi;

  const clientCard = (): Promise<SubscriberCard> => client.card(client.subscriberId);
  const change = (status: string, validFrom = TODAY, fields: object = {}) =>
    client.call("POST", "/objects/client-status", { subscriberId: client.subscriberId, status, validFrom, ...fields });
  const statusOf = async (id: string) => (await client.objectCard(id)).status;

  async function disconnected(): Promise<string> {
    const disconnectReasonId = await createReason(client);
    return client.createObject({ name: "Відключений", status: "disconnected", disconnectReasonId });
  }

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

  it("puts every active object on pause from one date, and the client with them", async () => {
    const first = await client.createObject({ name: "Перший" });
    const second = await client.createObject({ name: "Другий" });
    const paused = await client.createObject({ name: "Вже на паузі", status: "suspended", statusFrom: WEEK_AGO });
    const off = await disconnected();
    expect((await clientCard()).status).toBe("partially_suspended");

    const response = await change("suspended", YESTERDAY, { note: "Не оплатив" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ changed: 2 });
    for (const id of [first, second]) {
      expect((await client.history(id)).statuses).toMatchObject([
        { status: "suspended", validFrom: YESTERDAY, validTo: null, note: "Не оплатив" },
        { status: "active", validFrom: MONTH_AGO, validTo: YESTERDAY },
      ]);
    }
    expect((await client.history(paused)).statuses).toMatchObject([{ status: "suspended", validFrom: WEEK_AGO }]);
    expect(await statusOf(off)).toBe("disconnected");
    expect(await clientCard()).toMatchObject({
      status: "suspended",
      objectsActive: 0,
      objectsSuspended: 3,
      objectsDisconnected: 1,
    });
    const journal = await client.journal("object.status_changed");
    expect(journal.map((line) => line.entityId).sort()).toEqual([first, second].sort());
    expect(journal[0]?.changes).toEqual([{ field: "status", before: "active", after: "suspended" }]);
  });

  it("brings every suspended object back to work, and the disconnected stay off", async () => {
    const first = await client.createObject({ name: "Перший", status: "suspended" });
    const second = await client.createObject({ name: "Другий", status: "suspended" });
    const off = await disconnected();

    const response = await change("active");

    expect(response.json()).toEqual({ changed: 2 });
    expect([await statusOf(first), await statusOf(second), await statusOf(off)]).toEqual([
      "active",
      "active",
      "disconnected",
    ]);
    expect(await clientCard()).toMatchObject({ status: "active", objectsActive: 2, objectsDisconnected: 1 });
  });

  // О3 (D93): an object under repair comes back on its own card, and neither action moves it
  it("leaves an object under repair as it is, both ways", async () => {
    const working = await client.createObject({ name: "Робочий" });
    const repair = await client.createObject({ name: "На ремонті", status: "repair" });

    expect((await change("suspended")).json()).toEqual({ changed: 1 });
    expect(await statusOf(repair)).toBe("repair");
    expect(await clientCard()).toMatchObject({ status: "partially_suspended", objectsSuspended: 1, objectsRepair: 1 });

    expect((await change("active")).json()).toEqual({ changed: 1 });
    expect([await statusOf(working), await statusOf(repair)]).toEqual(["active", "repair"]);
    expect(await clientCard()).toMatchObject({ status: "active", objectsActive: 1, objectsRepair: 1 });
  });

  it("leaves the objects of another client and an open form as they were", async () => {
    const id = await client.createObject();
    const other = await client.createClient({ name: "Інший клієнт" });
    const [payer] = await client.payersOf(other.id);
    const foreign = await client.createObject({ subscriberId: other.id, payerId: payer?.id });
    const before: ObjectCard = await client.objectCard(id);

    await change("suspended");

    expect(await statusOf(foreign)).toBe("active");
    expect((await client.objectCard(id)).version).toBe(before.version);
  });

  it("refuses a date before the current status of any of them, names the latest and changes none", async () => {
    const early = await client.createObject({ name: "Давній" });
    await client.createObject({ name: "Свіжий", statusFrom: WEEK_AGO, connectedOn: WEEK_AGO, installedOn: WEEK_AGO });

    const response = await change("suspended", MONTH_AGO);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: "status_date_overlap",
      fieldErrors: {
        validFrom: `Об'єкт «Свіжий» має поточний статус з ${dateText(WEEK_AGO)}: вкажіть цю дату або пізнішу`,
      },
    });
    expect(await statusOf(early)).toBe("active");
    expect(await client.journal("object.status_changed")).toEqual([]);
  });

  it("takes the day the current status began, as a change of one object does (D61)", async () => {
    const id = await client.createObject({ statusFrom: TODAY, connectedOn: TODAY, installedOn: TODAY });

    expect((await change("suspended")).statusCode).toBe(200);
    expect((await client.history(id)).statuses).toMatchObject([
      { status: "suspended", validFrom: TODAY, validTo: null },
      { status: "active", validFrom: TODAY, validTo: TODAY },
    ]);
  });

  it("lets one of two pauses at once through, and the other finds nothing left", async () => {
    await client.createObject({ name: "Перший" });
    await client.createObject({ name: "Другий" });

    const responses = await Promise.all([change("suspended"), change("suspended")]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect(responses.find((response) => response.statusCode === 409)?.json()).toMatchObject({ code: "no_objects" });
    expect(await client.journal("object.status_changed")).toHaveLength(2);
  });

  it("goes along with a change of one of the objects at the same time, and each keeps one open period", async () => {
    const first = await client.createObject({ name: "Перший" });
    const second = await client.createObject({ name: "Другий" });
    const reasonId = await createReason(client);

    const responses = await Promise.all([
      change("suspended"),
      client.call("POST", `/objects/${first}/status`, { status: "disconnected", validFrom: TODAY, reasonId }),
    ]);

    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 204]);
    expect(await statusOf(first)).toBe("disconnected");
    for (const id of [first, second]) {
      const open = (await client.history(id)).statuses.filter((period) => period.validTo === null);
      expect(open).toEqual([expect.objectContaining({ status: await statusOf(id) })]);
    }
  });

  it("says when there is nothing to change, and refuses a day ahead", async () => {
    await client.createObject({ status: "suspended" });

    const none = await change("suspended");
    const ahead = await change("active", "2999-01-01");

    expect(none.statusCode).toBe(409);
    expect(none.json()).toMatchObject({ code: "no_objects", message: "У клієнта немає активних об'єктів" });
    expect(ahead.statusCode).toBe(400);
  });

  it("refuses a client in the archive", async () => {
    await disconnected();
    await client.call("POST", `/subscribers/${client.subscriberId}/archive`, {});

    const response = await change("active");

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "subscriber_archived" });
  });

  it("holds to the permission and to the level `own`", async () => {
    await client.createObject();
    const stranger = await owner.user.create({
      data: {
        email: `stranger-${client.subscriberId}@example.test`,
        fullName: "Інший менеджер",
        status: "active",
        role: { connect: { key: "manager" } },
      },
    });
    await owner.subscriber.update({ where: { id: client.subscriberId }, data: { managerId: stranger.id } });

    const forbidden = await withoutPermission(owner, "objects.status.change", () => change("suspended"));
    await setScope(owner, "objects.status.change", "own");
    try {
      expect((await change("suspended")).statusCode).toBe(404);
    } finally {
      await setScope(owner, "objects.status.change", "all");
    }

    expect(forbidden.statusCode).toBe(403);
    expect((await clientCard()).objectsActive).toBe(1);
  });

  it("asks the database the same number of times for few objects and for more", async () => {
    const { db: counted, statements } = createStatementLog(testAppDatabaseUrl());
    const run = (status: "suspended" | "active") =>
      changeClientObjectsStatus({ db: counted }, CONTEXT, ALL_RECORDS, {
        subscriberId: client.subscriberId,
        status,
        validFrom: TODAY,
        note: null,
      });
    try {
      for (let index = 0; index < FEW; index += 1) await client.createObject({ name: `Об'єкт ${index}` });
      await run("suspended");
      const atFew = statements.length;
      await run("active");
      for (let index = FEW; index < MORE; index += 1) await client.createObject({ name: `Об'єкт ${index}` });
      statements.length = 0;
      await run("suspended");

      expect(statements.length).toBe(atFew);
    } finally {
      await counted.$disconnect();
    }
  });
});
