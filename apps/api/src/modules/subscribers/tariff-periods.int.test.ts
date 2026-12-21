import { addDays, firstOfNextMonth, todayKyiv, type SubscriberListItem } from "@gps_crm/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbClient } from "../../core/db/client.js";
import { connectTestAppDatabase, connectTestDatabase } from "../../core/db/test-database.js";
import { createTariff, items, withoutPermission } from "../../test-references.js";
import { resetClients, startClientApi, type ClientApi } from "../../test-clients.js";

const today = todayKyiv();
const NEXT_FIRST = firstOfNextMonth(today);
const LAST_WEEK = addDays(today, -7);
const LAST_MONTH = addDays(today, -30);

describe("the tariff of a client", () => {
  const owner: DbClient = connectTestDatabase();
  const db: DbClient = connectTestAppDatabase();
  let client: ClientApi;
  let otherTariff: string;

  const change = (id: string, validFrom: string, tariffId = otherTariff) =>
    client.call("POST", `/subscribers/${id}/tariff`, { programId: client.place.programId, tariffId, validFrom });
  const periods = async (id: string) => (await client.card(id)).tariffHistory;

  beforeAll(async () => {
    client = await startClientApi(db, owner);
  });

  beforeEach(async () => {
    await resetClients(client, owner);
    otherTariff = await createTariff(client, client.place, { name: "Тариф 2" });
  });

  afterAll(async () => {
    await client.app.close();
    await db.$disconnect();
    await owner.$disconnect();
  });

  // D96: the form of a new client asks no date
  it("puts the first tariff of a new client from the day it is made when no day comes", async () => {
    const { id } = await client.createClient({ tariffValidFrom: undefined });

    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: client.tariffId, validFrom: today, validTo: null }),
    ]);
  });

  it("opens a new version and closes the one before it on the same day", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });

    const response = await change(id, LAST_WEEK);

    expect(response.statusCode).toBe(204);
    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: otherTariff, validFrom: LAST_WEEK, validTo: null, tariffName: "Тариф 2" }),
      expect.objectContaining({ tariffId: client.tariffId, validFrom: LAST_MONTH, validTo: LAST_WEEK }),
    ]);
    expect(await client.card(id)).toMatchObject({ tariffId: otherTariff });
  });

  it("does not take the version of the client: a form left open stays valid", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });

    await change(id, today);

    expect(await client.card(id)).toMatchObject({ version: 1 });
  });

  // D93, К7 (owner, 26.11.2026): any day ahead for a change too, and a later change replaces the planned one
  it("takes any day ahead and replaces a planned change with a later one", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
    const third = await createTariff(client, client.place, { name: "Тариф 3" });
    const later = addDays(NEXT_FIRST, 14);

    expect((await change(id, NEXT_FIRST)).statusCode).toBe(204);
    expect((await change(id, later, third)).statusCode).toBe(204);

    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: third, validFrom: later, validTo: null }),
      expect.objectContaining({ tariffId: client.tariffId, validFrom: LAST_MONTH, validTo: later }),
    ]);
    expect(await client.card(id)).toMatchObject({ tariffId: third });
  });

  // D91 after a replacement: the tariff in force, put back over a planned one, keeps the day it took over
  it("keeps the day of the tariff in force when a planned change goes back to it", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
    await change(id, NEXT_FIRST);

    expect((await change(id, addDays(NEXT_FIRST, 14), client.tariffId)).statusCode).toBe(204);

    const rows = items<SubscriberListItem>(await client.call("GET", "/subscribers"));
    expect(rows.find((row) => row.id === id)).toMatchObject({ tariffFrom: LAST_MONTH });
    // D97: and no version of its own after it
    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: client.tariffId, validFrom: LAST_MONTH, validTo: null }),
    ]);
  });

  // D97 (owner, 21.12.2026, step 37в on staging): the card showed «Наступний тариф» the same as the one in force
  it("cancels a planned change when a change on its date goes back to the tariff in force", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
    await change(id, NEXT_FIRST);

    expect((await change(id, NEXT_FIRST, client.tariffId)).statusCode).toBe(204);

    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: client.tariffId, validFrom: LAST_MONTH, validTo: null }),
    ]);
    expect(await client.card(id)).toMatchObject({ tariffId: client.tariffId });
    const lines = await client.journal("subscriber.tariff_changed");
    expect(lines.map(({ changes }) => changes)).toEqual([
      [{ field: "tariff", before: "Тариф 2", after: "Тариф 1" }],
      [{ field: "tariff", before: "Тариф 1", after: "Тариф 2" }],
    ]);
  });

  it("writes nothing for the tariff in force with nothing planned", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });

    expect((await change(id, NEXT_FIRST, client.tariffId)).statusCode).toBe(204);
    expect((await change(id, LAST_WEEK, client.tariffId)).statusCode).toBe(204);

    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: client.tariffId, validFrom: LAST_MONTH, validTo: null }),
    ]);
    expect(await client.journal("subscriber.tariff_changed")).toEqual([]);
  });

  it("replaces the only, planned, first tariff of a new client with a later one", async () => {
    const { id } = await client.createClient({ tariffValidFrom: NEXT_FIRST });
    const later = addDays(NEXT_FIRST, 20);

    expect((await change(id, later)).statusCode).toBe(204);

    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: otherTariff, validFrom: later, validTo: null }),
    ]);
    const rows = items<SubscriberListItem>(await client.call("GET", "/subscribers"));
    expect(rows.find((row) => row.id === id)).toMatchObject({ tariffFrom: later });
  });

  // К7 (D93): the first tariff of a new client may begin on any day ahead
  it("puts a new client on its tariff from any day ahead", async () => {
    const later = addDays(NEXT_FIRST, 14);

    const { id } = await client.createClient({ tariffValidFrom: later });

    expect(await periods(id)).toEqual([expect.objectContaining({ validFrom: later, validTo: null })]);
    // D91: the list shows the day the tariff takes over
    const rows = items<SubscriberListItem>(await client.call("GET", "/subscribers"));
    expect(rows.find((row) => row.id === id)).toMatchObject({ tariffFrom: later });
  });

  it("replaces a first tariff far ahead with an earlier change, not refuses it", async () => {
    const { id } = await client.createClient({ tariffValidFrom: addDays(NEXT_FIRST, 14) });

    expect((await change(id, NEXT_FIRST)).statusCode).toBe(204);

    expect(await periods(id)).toEqual([
      expect.objectContaining({ tariffId: otherTariff, validFrom: NEXT_FIRST, validTo: null }),
    ]);
  });

  it("fixes a mistake with a new version of the same date", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
    await change(id, LAST_WEEK);

    const response = await change(id, LAST_WEEK, client.tariffId);

    expect(response.statusCode).toBe(204);
    const history = await periods(id);
    expect(history.map((period) => [period.tariffId, period.validFrom, period.validTo])).toEqual([
      [client.tariffId, LAST_WEEK, null],
      [client.tariffId, LAST_MONTH, LAST_WEEK],
    ]);
  });

  it("drops a version that has not begun in favour of a date before it", async () => {
    const { id } = await client.createClient({ tariffValidFrom: NEXT_FIRST });
    const third = await createTariff(client, client.place, { name: "Тариф 3" });

    expect((await change(id, LAST_WEEK, third)).statusCode).toBe(204);

    expect((await periods(id)).map((period) => period.tariffId)).toEqual([third]);
    expect(await client.card(id)).toMatchObject({ tariffId: third });
  });

  it("refuses a date behind a version that has begun: a past version is not edited", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_WEEK });

    const response = await change(id, LAST_MONTH);

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "tariff_date_overlap" });
    expect(await periods(id)).toHaveLength(1);
  });

  it("leaves no two versions over one day, whatever the database is asked", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });

    await expect(
      owner.subscriberTariffPeriod.create({
        data: { subscriberId: id, tariffId: otherTariff, validFrom: new Date(`${LAST_WEEK}T00:00:00Z`) },
      }),
    ).rejects.toThrow();
  });

  it("writes the change with its date to the journal", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });

    await change(id, LAST_WEEK);

    const [line] = await client.journal("subscriber.tariff_changed");
    expect(line?.changes).toEqual([{ field: "tariff", before: "Тариф 1", after: "Тариф 2" }]);
    expect(line?.details).toEqual(expect.arrayContaining([{ field: "validFrom", value: LAST_WEEK }]));
  });

  it("moves the mark of a chosen tariff to the new one", async () => {
    const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
    expect((await owner.tariff.findUniqueOrThrow({ where: { id: otherTariff } })).selectedAt).toBeNull();

    await change(id, today);

    expect((await owner.tariff.findUniqueOrThrow({ where: { id: otherTariff } })).selectedAt).not.toBeNull();
  });

  it("does not let a second transaction change the price of a tariff taken a moment ago", async () => {
    const results = await Promise.all([
      client.createClient(),
      client.patch(`/tariffs/${client.tariffId}`, {
        programId: client.place.programId,
        name: "Тариф 1",
        billingModel: "month",
        priceKop: 55_555,
        version: 1,
      }),
    ]);

    const { priceKop } = await owner.tariff.findUniqueOrThrow({ where: { id: client.tariffId } });
    const isPriceChanged = results[1].statusCode === 204;
    expect(Number(priceKop)).toBe(isPriceChanged ? 55_555 : 10_000);
    expect(await owner.subscriber.count()).toBe(1);
  });

  // К12 of D94: the date of a version corrected after saving, without choosing the tariff again
  describe("the date of a version", () => {
    const moveDate = (id: string, periodId: string, validFrom: string) =>
      client.call("PATCH", `/subscribers/${id}/tariff-date`, { periodId, validFrom });
    const tariffFromOf = async (id: string) =>
      items<SubscriberListItem>(await client.call("GET", "/subscribers")).find((row) => row.id === id)?.tariffFrom;

    it("moves the only version back or ahead, and the list follows", async () => {
      const { id } = await client.createClient({ tariffValidFrom: today });
      const [only] = await periods(id);

      expect((await moveDate(id, only!.id, LAST_MONTH)).statusCode).toBe(204);
      expect(await periods(id)).toEqual([
        expect.objectContaining({ id: only!.id, validFrom: LAST_MONTH, validTo: null }),
      ]);
      expect(await tariffFromOf(id)).toBe(LAST_MONTH);

      expect((await moveDate(id, only!.id, NEXT_FIRST)).statusCode).toBe(204);
      expect(await tariffFromOf(id)).toBe(NEXT_FIRST);
      expect(await client.card(id)).toMatchObject({ tariffId: client.tariffId, version: 1 });
    });

    it("takes the end of the version before along, back and ahead", async () => {
      const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
      await change(id, LAST_WEEK);
      const [current] = await periods(id);
      const earlier = addDays(LAST_WEEK, -3);

      expect((await moveDate(id, current!.id, earlier)).statusCode).toBe(204);
      expect(await periods(id)).toEqual([
        expect.objectContaining({ tariffId: otherTariff, validFrom: earlier, validTo: null }),
        expect.objectContaining({ tariffId: client.tariffId, validFrom: LAST_MONTH, validTo: earlier }),
      ]);

      expect((await moveDate(id, current!.id, today)).statusCode).toBe(204);
      expect(await periods(id)).toEqual([
        expect.objectContaining({ validFrom: today, validTo: null }),
        expect.objectContaining({ validFrom: LAST_MONTH, validTo: today }),
      ]);
      expect(await tariffFromOf(id)).toBe(today);
    });

    it("stays between the version before and the planned one, saying which day under the field", async () => {
      const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
      await change(id, LAST_WEEK);
      await change(id, NEXT_FIRST, client.tariffId);
      const [, current] = await periods(id);

      const before = await moveDate(id, current!.id, LAST_MONTH);
      const after = await moveDate(id, current!.id, NEXT_FIRST);

      expect(before.statusCode).toBe(409);
      const refused = before.json<{ code: string; fieldErrors?: { validFrom?: string } }>();
      expect(refused.code).toBe("tariff_date_outside");
      expect(refused.fieldErrors?.validFrom).toContain("пізніше за");
      expect(after.json<{ message: string }>().message).toContain("раніше за");
      expect((await periods(id)).map((period) => period.validFrom)).toEqual([NEXT_FIRST, LAST_WEEK, LAST_MONTH]);
    });

    it("refuses a version that is no longer there and writes nothing for the same date", async () => {
      const { id } = await client.createClient({ tariffValidFrom: NEXT_FIRST });
      const [planned] = await periods(id);
      await change(id, addDays(NEXT_FIRST, 5));

      const gone = await moveDate(id, planned!.id, today);
      const [now] = await periods(id);
      const same = await moveDate(id, now!.id, now!.validFrom);

      expect(gone.statusCode).toBe(409);
      expect(gone.json()).toMatchObject({ code: "tariff_version_changed" });
      expect(same.statusCode).toBe(204);
      expect(await client.journal("subscriber.tariff_date_changed")).toEqual([]);
    });

    // П27: what has ended stays as it was, though a tab left open still names it
    it("refuses a version that has ended, an archived client and a field it does not know", async () => {
      const { id } = await client.createClient({ tariffValidFrom: LAST_MONTH });
      await change(id, LAST_WEEK);
      const [current, ended] = await periods(id);

      const past = await moveDate(id, ended!.id, addDays(LAST_MONTH, -5));
      const extra = await client.call("PATCH", `/subscribers/${id}/tariff-date`, {
        periodId: current!.id,
        validFrom: today,
        note: "зайве",
      });
      const badId = await moveDate(id, "not-an-id", today);
      expect((await client.call("POST", `/subscribers/${id}/archive`, {})).statusCode).toBe(204);
      const archived = await moveDate(id, current!.id, today);

      expect(past.statusCode).toBe(409);
      expect(past.json()).toMatchObject({ code: "tariff_version_changed" });
      expect(extra.statusCode).toBe(400);
      expect(badId.json<{ fieldErrors: { periodId: string } }>().fieldErrors.periodId).toBe(
        "Некоректний ідентифікатор",
      );
      expect(archived.json()).toMatchObject({ code: "subscriber_archived" });
      expect((await periods(id)).map((period) => period.validFrom)).toEqual([LAST_WEEK, LAST_MONTH]);
    });

    it("writes the old and the new date to the journal, and needs the right to change a client", async () => {
      const { id } = await client.createClient({ tariffValidFrom: today });
      const [only] = await periods(id);

      await moveDate(id, only!.id, LAST_WEEK);
      const denied = await withoutPermission(owner, "subscribers.write", () => moveDate(id, only!.id, LAST_MONTH));

      const [line] = await client.journal("subscriber.tariff_date_changed");
      expect(line?.changes).toEqual([{ field: "validFrom", before: today, after: LAST_WEEK }]);
      expect(denied.statusCode).toBe(403);
    });
  });
});
