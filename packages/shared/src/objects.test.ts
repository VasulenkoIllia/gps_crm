import { describe, expect, it } from "vitest";
import { addDays, firstOfNextMonth, todayKyiv } from "./dates.ts";
import {
  clientObjectsStatusSchema,
  objectListQuerySchema,
  nextObjectStatuses,
  objectCreateSchema,
  objectServerChangeSchema,
  objectStatusChangeSchema,
  objectTariffOn,
  objectTermsChangeSchema,
  replaceDeviceSchema,
  replaceSimSchema,
  workBeforeTrackerText,
} from "./objects.ts";

const SOME_ID = "0190b5a0-0000-7000-8000-000000000001";
const TODAY = todayKyiv();

const form = {
  subscriberId: SOME_ID,
  name: "Об'єкт",
  status: "active",
  statusFrom: TODAY,
  connectedOn: TODAY,
  device: { imei: "490154203237518" },
  installedOn: TODAY,
  sim: { iccid: "8938012345678901234" },
  payerId: SOME_ID,
  serverId: SOME_ID,
};

describe("objectCreateSchema", () => {
  it("takes the fields the client marked as required", () => {
    expect(objectCreateSchema.safeParse(form).success).toBe(true);
  });

  // D96, Д6: the server is the object's, not the tariff's
  it("wants a server", () => {
    const { error } = objectCreateSchema.safeParse({ ...form, serverId: "" });
    expect(error?.issues.map(({ path, message }) => [path, message])).toEqual([[["serverId"], "Оберіть сервер"]]);
  });

  // О6 of D96: a SIM of the client's own, with its number at most, instead of one of ours
  it("takes a SIM of the client in place of ours, never both and never none", () => {
    const withoutSim = { ...form, sim: undefined };
    expect(objectCreateSchema.parse({ ...withoutSim, clientSim: {} }).clientSim).toEqual({ msisdn: null });
    expect(objectCreateSchema.parse({ ...withoutSim, clientSim: { msisdn: "" } }).clientSim).toEqual({ msisdn: null });
    const numbered = objectCreateSchema.parse({ ...withoutSim, clientSim: { msisdn: "067 123 45 67" } });
    expect(numbered.clientSim).toEqual({ msisdn: "+380671234567" });
    expect(objectCreateSchema.safeParse({ ...withoutSim, clientSim: { msisdn: "12345" } }).success).toBe(false);
    for (const input of [withoutSim, { ...form, clientSim: {} }]) {
      const { error } = objectCreateSchema.safeParse(input);
      expect(error?.issues.map(({ path, message }) => [path, message])).toEqual([
        [["sim"], "Оберіть SIM-картку: нашу або SIM клієнта"],
      ]);
    }
  });

  it("takes an object without a name, and spaces as no name (О2)", () => {
    for (const name of [undefined, null, "", "   "]) {
      expect(objectCreateSchema.parse({ ...form, name }).name ?? null).toBeNull();
    }
    const withoutName: Partial<typeof form> = { ...form };
    delete withoutName.name;
    expect(objectCreateSchema.parse(withoutName).name).toBeUndefined();
    expect(objectCreateSchema.parse({ ...form, name: " Вантажівка " }).name).toBe("Вантажівка");
    expect(objectCreateSchema.safeParse({ ...form, name: 123 }).success).toBe(false);
    expect(objectCreateSchema.safeParse({ ...form, name: "я".repeat(301) }).success).toBe(false);
  });

  it("wants the date a tracker went on", () => {
    const { success, error } = objectCreateSchema.safeParse({ ...form, installedOn: "" });
    expect(success).toBe(false);
    expect(error?.issues[0]?.path).toEqual(["installedOn"]);
  });

  it("wants a reason only for a disconnected object", () => {
    expect(objectCreateSchema.safeParse({ ...form, status: "disconnected" }).success).toBe(false);
    const reason = { disconnectReasonId: SOME_ID };
    expect(objectCreateSchema.safeParse({ ...form, status: "disconnected", ...reason }).success).toBe(true);
    expect(objectCreateSchema.safeParse({ ...form, ...reason }).success).toBe(false);
  });

  it("refuses a status or a tracker before the object was connected", () => {
    const earlier = addDays(TODAY, -1);
    expect(objectCreateSchema.safeParse({ ...form, statusFrom: earlier }).success).toBe(false);
    expect(objectCreateSchema.safeParse({ ...form, installedOn: earlier }).success).toBe(false);
  });

  // D96: the form asks one date, the one of the status, and the other two follow it
  it("takes the day of the status for a connection and a tracker left out", () => {
    const withoutDates = { ...form, connectedOn: undefined, installedOn: undefined };
    const since = addDays(TODAY, -30);
    const parsed = objectCreateSchema.parse({ ...withoutDates, statusFrom: since });
    expect([parsed.connectedOn, parsed.installedOn]).toEqual([since, since]);
    const connected = addDays(TODAY, -40);
    const withConnection = objectCreateSchema.parse({ ...withoutDates, statusFrom: since, connectedOn: connected });
    expect([withConnection.connectedOn, withConnection.installedOn]).toEqual([connected, connected]);
    expect(objectCreateSchema.parse({ ...form, connectedOn: null, installedOn: null }).installedOn).toBe(TODAY);
  });

  it("measures a tracker against the day of the status when the connection is left out", () => {
    const earlier = addDays(TODAY, -1);
    const input = { ...form, connectedOn: undefined, installedOn: earlier };
    const { success, error } = objectCreateSchema.safeParse(input);
    expect(success).toBe(false);
    expect(error?.issues[0]?.path).toEqual(["installedOn"]);
    expect(error?.issues[0]?.message).toBe("Дата встановлення раніше дати «Активний з»");
  });

  it("wants the connection of an object made suspended, repaired or disconnected", () => {
    const withoutConnection = { ...form, connectedOn: undefined, status: "suspended" };
    const { success, error } = objectCreateSchema.safeParse(withoutConnection);
    expect(success).toBe(false);
    expect(error?.issues.map((issue) => issue.path)).toEqual([["connectedOn"]]);
    const connected = { ...withoutConnection, connectedOn: addDays(TODAY, -10), installedOn: undefined };
    expect(objectCreateSchema.parse(connected).installedOn).toBe(addDays(TODAY, -10));
  });

  it("refuses a date ahead for a status, and allows any day ahead for an own tariff", () => {
    const next = firstOfNextMonth(TODAY);
    expect(objectCreateSchema.safeParse({ ...form, statusFrom: next }).success).toBe(false);
    const ownTariff = { programId: SOME_ID, tariffId: SOME_ID, validFrom: next };
    expect(objectCreateSchema.safeParse({ ...form, ownTariff }).success).toBe(true);
    // D93, К7 (owner, 26.11.2026): every date of a tariff goes by one rule, any day ahead
    const later = { ...ownTariff, validFrom: addDays(next, 1) };
    expect(objectCreateSchema.safeParse({ ...form, ownTariff: later }).success).toBe(true);
  });
});

describe("objectStatusChangeSchema", () => {
  it("wants a reason for a disconnection", () => {
    const change = { status: "disconnected", validFrom: TODAY };
    expect(objectStatusChangeSchema.safeParse(change).success).toBe(false);
    expect(objectStatusChangeSchema.safeParse({ ...change, reasonId: SOME_ID }).success).toBe(true);
  });
});

describe("clientObjectsStatusSchema", () => {
  it("takes a pause and a return to work, a day ahead neither (К11)", () => {
    const change = { subscriberId: SOME_ID, status: "suspended", validFrom: TODAY };
    expect(clientObjectsStatusSchema.safeParse(change).success).toBe(true);
    expect(clientObjectsStatusSchema.safeParse({ ...change, status: "active" }).success).toBe(true);
    expect(clientObjectsStatusSchema.safeParse({ ...change, status: "disconnected" }).success).toBe(false);
    expect(clientObjectsStatusSchema.safeParse({ ...change, validFrom: addDays(TODAY, 1) }).success).toBe(false);
  });
});

describe("objectListQuerySchema", () => {
  it("refuses a cursor its sort column cannot hold", () => {
    const cursor = `не-ідентифікатор_${SOME_ID}`;
    expect(objectListQuerySchema.safeParse({ sort: "subscriber", cursor }).success).toBe(false);
    expect(objectListQuerySchema.safeParse({ sort: "connectedOn", cursor }).success).toBe(false);
    expect(objectListQuerySchema.safeParse({ sort: "name", cursor }).success).toBe(true);
    expect(objectListQuerySchema.safeParse({ sort: "subscriber", cursor: `${SOME_ID}_${SOME_ID}` }).success).toBe(true);
  });
});

describe("objectTermsChangeSchema", () => {
  it("wants something to change", () => {
    expect(objectTermsChangeSchema.safeParse({ validFrom: TODAY }).success).toBe(false);
  });

  it("gives a payer no date ahead, and a tariff the first of the next month", () => {
    const validFrom = firstOfNextMonth(TODAY);
    expect(objectTermsChangeSchema.safeParse({ validFrom, payerId: SOME_ID }).success).toBe(false);
    expect(objectTermsChangeSchema.safeParse({ validFrom, ownTariff: null }).success).toBe(true);
  });

  it("gives a payer no date ahead through a change of the tariff either", () => {
    const validFrom = firstOfNextMonth(TODAY);
    expect(objectTermsChangeSchema.safeParse({ validFrom, payerId: SOME_ID, ownTariff: null }).success).toBe(false);
  });
});

describe("objectServerChangeSchema", () => {
  it("takes a server and nothing else", () => {
    expect(objectServerChangeSchema.safeParse({ serverId: SOME_ID }).success).toBe(true);
    expect(objectServerChangeSchema.safeParse({}).success).toBe(false);
    expect(objectServerChangeSchema.safeParse({ serverId: SOME_ID, validFrom: TODAY }).success).toBe(false);
  });

  it("is named with a tariff of another program", () => {
    const change = { validFrom: TODAY, ownTariff: { programId: SOME_ID, tariffId: SOME_ID }, serverId: SOME_ID };
    expect(objectTermsChangeSchema.safeParse(change).success).toBe(true);
  });
});

describe("replaceDeviceSchema", () => {
  const change = { device: { deviceId: SOME_ID }, installedOn: TODAY };

  it("wants the SIM either moved or chosen", () => {
    expect(replaceDeviceSchema.safeParse({ ...change, moveSim: true }).success).toBe(true);
    expect(replaceDeviceSchema.safeParse({ ...change, moveSim: false }).success).toBe(false);
    const sim = { simId: SOME_ID };
    expect(replaceDeviceSchema.safeParse({ ...change, moveSim: false, sim }).success).toBe(true);
    expect(replaceDeviceSchema.safeParse({ ...change, moveSim: true, sim }).success).toBe(false);
  });

  it("takes a SIM of the client as the one chosen (О6)", () => {
    const clientSim = { msisdn: "+380671234567" };
    expect(replaceDeviceSchema.safeParse({ ...change, moveSim: false, clientSim }).success).toBe(true);
    expect(replaceDeviceSchema.safeParse({ ...change, moveSim: true, clientSim }).success).toBe(false);
    const both = { ...change, moveSim: false, clientSim, sim: { simId: SOME_ID } };
    expect(replaceDeviceSchema.safeParse(both).success).toBe(false);
  });
});

describe("replaceSimSchema", () => {
  const change = { installedOn: TODAY };

  it("puts one of ours or one of the client in (О6)", () => {
    expect(replaceSimSchema.safeParse({ ...change, sim: { simId: SOME_ID } }).success).toBe(true);
    expect(replaceSimSchema.safeParse({ ...change, clientSim: {} }).success).toBe(true);
    expect(replaceSimSchema.safeParse(change).success).toBe(false);
    expect(replaceSimSchema.safeParse({ ...change, sim: { simId: SOME_ID }, clientSim: {} }).success).toBe(false);
  });
});

describe("nextObjectStatuses", () => {
  it("leaves a disconnected object one way", () => {
    expect(nextObjectStatuses("disconnected")).toEqual(["active"]);
    expect(nextObjectStatuses("active")).toEqual(["suspended", "repair", "disconnected"]);
  });

  // О3 (D93): a repair comes and goes as a pause does
  it("lets a working object go to repair and come back", () => {
    expect(nextObjectStatuses("suspended")).toEqual(["active", "repair", "disconnected"]);
    expect(nextObjectStatuses("repair")).toEqual(["active", "suspended", "disconnected"]);
  });
});

describe("objectTariffOn", () => {
  const client = [
    { tariffId: "new", validFrom: "2026-12-01", validTo: null },
    { tariffId: "old", validFrom: "2026-01-01", validTo: "2026-12-01" },
  ];
  const clientTerm = { ownTariffId: null, validFrom: "2026-02-01", validTo: null };

  it("follows the client on a version of its own date", () => {
    expect(objectTariffOn("2026-11-30", [clientTerm], client)).toEqual({ tariffId: "old", isOwn: false });
    expect(objectTariffOn("2026-12-01", [clientTerm], client)).toEqual({ tariffId: "new", isOwn: false });
  });

  it("holds an own tariff from its date and goes back after", () => {
    const terms = [
      { ownTariffId: null, validFrom: "2026-06-01", validTo: null },
      { ownTariffId: "own", validFrom: "2026-03-01", validTo: "2026-06-01" },
      { ownTariffId: null, validFrom: "2026-02-01", validTo: "2026-03-01" },
    ];
    expect(objectTariffOn("2026-02-28", terms, client)?.tariffId).toBe("old");
    expect(objectTariffOn("2026-03-01", terms, client)).toEqual({ tariffId: "own", isOwn: true });
    expect(objectTariffOn("2026-06-01", terms, client)?.isOwn).toBe(false);
  });

  it("falls to the first version before any of them begins", () => {
    const future = [{ tariffId: "first", validFrom: "2027-01-01", validTo: null }];
    expect(objectTariffOn("2026-11-01", [clientTerm], future)?.tariffId).toBe("first");
  });

  it("skips a version replaced before it began", () => {
    const replaced = [
      { ownTariffId: null, validFrom: "2026-02-01", validTo: null },
      { ownTariffId: "own", validFrom: "2026-02-01", validTo: "2026-02-01" },
    ];
    expect(objectTariffOn("2026-02-01", replaced, client)?.isOwn).toBe(false);
  });
});

// Р8 of the manual test of 05.11.2026: an object active 24 days before its tracker, saved without a word
describe("workBeforeTrackerText", () => {
  it("warns when the object works before the tracker came", () => {
    expect(workBeforeTrackerText({ status: "active", statusFrom: "2026-10-01", installedOn: "2026-10-25" })).toContain(
      "25.10.2026",
    );
    expect(workBeforeTrackerText({ connectedOn: "2026-10-01", installedOn: "2026-10-25" })).not.toBeNull();
  });

  it("says nothing for a disconnected object, the same day or no tracker date", () => {
    expect(workBeforeTrackerText({ status: "disconnected", statusFrom: "2026-10-01", installedOn: "2026-10-25" })).toBe(
      null,
    );
    expect(workBeforeTrackerText({ status: "active", statusFrom: "2026-10-25", installedOn: "2026-10-25" })).toBeNull();
    expect(workBeforeTrackerText({ status: "active", statusFrom: "2026-10-01" })).toBeNull();
  });
});
