import { describe, expect, it } from "vitest";
import {
  correctableVersion,
  isLivePeriod,
  periodAfter,
  periodOn,
  planReturn,
  planStart,
  planVersion,
  valueSince,
} from "./periods.ts";

const TODAY = "2026-11-15";
const version = (id: string, validFrom: string, validTo: string | null = null) => ({ id, validFrom, validTo });

describe("isLivePeriod", () => {
  it("takes an empty period for a version that never was", () => {
    expect(isLivePeriod(version("a", "2026-01-01", "2026-01-01"))).toBe(false);
    expect(isLivePeriod(version("a", "2026-01-01", "2026-01-02"))).toBe(true);
    expect(isLivePeriod(version("a", "2026-01-01"))).toBe(true);
  });
});

describe("periodOn", () => {
  const history = [version("next", "2026-12-01"), version("now", "2026-02-01", "2026-12-01")];

  it("finds the period a date falls into, its end not included", () => {
    expect(periodOn(history, "2026-02-01")?.id).toBe("now");
    expect(periodOn(history, "2026-11-30")?.id).toBe("now");
    expect(periodOn(history, "2026-12-01")?.id).toBe("next");
  });

  it("finds nothing before the first one, and never an empty one", () => {
    expect(periodOn(history, "2026-01-31")).toBeNull();
    expect(periodOn([version("gone", "2026-02-01", "2026-02-01")], "2026-02-01")).toBeNull();
  });
});

// П3 of the manual test of 05.11.2026: a card took the newest version for the current one, though it had not begun
describe("periodAfter", () => {
  it("finds the version planned after a date, and none once it has begun", () => {
    const history = [version("next", "2026-12-01"), version("now", "2026-02-01", "2026-12-01")];
    expect(periodAfter(history, TODAY)?.id).toBe("next");
    expect(periodAfter(history, "2026-12-01")).toBeNull();
  });

  it("takes the earliest of the planned ones, and never an empty one", () => {
    const history = [
      version("replaced", "2027-01-01", "2027-01-01"),
      version("later", "2027-02-01"),
      version("sooner", "2026-12-01", "2027-02-01"),
    ];
    expect(periodAfter(history, TODAY)?.id).toBe("sooner");
  });
});

// D91: the list marks a tariff as planned only when the tariff itself has not begun
describe("valueSince", () => {
  const tariff = (id: string, tariffId: string, validFrom: string, validTo: string | null = null) => ({
    ...version(id, validFrom, validTo),
    tariffId,
  });
  const isSameTariff = (one: { tariffId: string }, other: { tariffId: string }) => one.tariffId === other.tariffId;

  it("takes the start of the newest version, planned or not", () => {
    const history = [tariff("next", "B", "2026-12-01"), tariff("now", "A", "2026-02-01", "2026-12-01")];
    expect(valueSince(history, isSameTariff)).toBe("2026-12-01");
  });

  it("goes back over versions that repeat the value, in any order of the input", () => {
    const history = [
      tariff("first", "A", "2026-01-01", "2026-02-01"),
      tariff("payer", "B", "2026-12-01"),
      tariff("now", "B", "2026-02-01", "2026-12-01"),
    ];
    expect(valueSince(history, isSameTariff)).toBe("2026-02-01");
  });

  it("skips an empty version and finds nothing without a live one", () => {
    const history = [tariff("gone", "B", "2026-12-01", "2026-12-01"), tariff("now", "A", "2026-02-01")];
    expect(valueSince(history, isSameTariff)).toBe("2026-02-01");
    expect(valueSince([tariff("gone", "B", "2026-12-01", "2026-12-01")], isSameTariff)).toBeNull();
  });
});

describe("planVersion", () => {
  it("closes the version in force on the new date", () => {
    expect(planVersion([version("a", "2026-01-01")], "2026-11-15", TODAY).closings).toEqual([
      { id: "a", validTo: "2026-11-15" },
    ]);
  });

  it("empties a version of the same date and one that has not begun", () => {
    const plan = planVersion(
      [version("next", "2026-12-01"), version("a", "2026-11-15", "2026-12-01")],
      "2026-11-15",
      TODAY,
    );
    expect(plan.blockedBy).toBeNull();
    expect(plan.closings).toEqual([
      { id: "next", validTo: "2026-12-01" },
      { id: "a", validTo: "2026-11-15" },
    ]);
  });

  it("refuses a date before a version that has begun", () => {
    const history = [version("b", "2026-10-01"), version("a", "2026-01-01", "2026-10-01")];
    expect(planVersion(history, "2026-09-01", TODAY).blockedBy?.id).toBe("b");
  });

  it("leaves alone what ended before the new date", () => {
    const history = [version("b", "2026-10-01"), version("a", "2026-01-01", "2026-10-01")];
    expect(planVersion(history, "2026-10-05", TODAY).closings).toEqual([{ id: "b", validTo: "2026-10-05" }]);
  });

  // D93, К7: any day ahead, and one planned change at a time
  it("replaces a planned version with a later one and runs the one in force up to it", () => {
    const history = [version("next", "2026-12-01"), version("a", "2026-01-01", "2026-12-01")];
    const plan = planVersion(history, "2026-12-20", TODAY);
    expect(plan.blockedBy).toBeNull();
    expect(plan.closings).toEqual([
      { id: "next", validTo: "2026-12-01" },
      { id: "a", validTo: "2026-12-20" },
    ]);
  });

  it("does not stretch a version that ended before a gap", () => {
    expect(planVersion([version("a", "2026-01-01", "2026-03-01")], "2026-06-01", TODAY).closings).toEqual([]);
  });

  it("replaces a planned version with an earlier one ahead", () => {
    const history = [version("next", "2027-01-01"), version("a", "2026-01-01", "2027-01-01")];
    expect(planVersion(history, "2026-12-10", TODAY).closings).toEqual([
      { id: "next", validTo: "2027-01-01" },
      { id: "a", validTo: "2026-12-10" },
    ]);
  });
});

// D97: a change back to the value of the version in force cancels the planned one instead of repeating that value
describe("planReturn", () => {
  const valued = (id: string, value: string, validFrom: string, validTo: string | null = null) => ({
    ...version(id, validFrom, validTo),
    value,
  });
  const back = (history: ReturnType<typeof valued>[], validFrom: string, value = "A") =>
    planReturn(history, validFrom, TODAY, (period) => period.value === value);
  const planned = [valued("next", "B", "2026-12-01"), valued("a", "A", "2026-01-01", "2026-12-01")];

  it.each([
    ["on the date of the planned one", "2026-12-01"],
    ["later than it", "2026-12-20"],
    ["today", TODAY],
  ])("cancels the planned version and reopens the one in force, %s", (_, validFrom) => {
    expect(back(planned, validFrom)).toEqual({ cancelled: [{ id: "next", validTo: "2026-12-01" }], reopened: "a" });
  });

  it("cancels a planned version when the change comes before it", () => {
    const history = [valued("next", "B", "2027-01-01"), valued("a", "A", "2026-01-01", "2027-01-01")];
    expect(back(history, "2026-12-10")).toEqual({ cancelled: [{ id: "next", validTo: "2027-01-01" }], reopened: "a" });
  });

  it("has nothing to do with nothing planned", () => {
    expect(back([valued("a", "A", "2026-01-01")], "2026-12-01")).toEqual({ cancelled: [], reopened: null });
  });

  it("leaves a version that has begun to a new one of its date, as a mistake is fixed (П27)", () => {
    const history = [valued("b", "B", "2026-11-01"), valued("a", "A", "2026-01-01", "2026-11-01")];
    expect(back(history, "2026-11-01")).toBeNull();
  });

  it("is no return for another value, after a gap, before a version that has begun, or with nothing before it", () => {
    expect(back(planned, "2026-12-01", "C")).toBeNull();
    expect(back([valued("a", "A", "2026-01-01", "2026-03-01")], "2026-06-01")).toBeNull();
    const begun = [valued("b", "B", "2026-10-01"), valued("a", "A", "2026-01-01", "2026-10-01")];
    expect(back(begun, "2026-09-01")).toBeNull();
    expect(back([valued("first", "A", "2026-12-01")], "2026-12-20")).toBeNull();
  });
});

// К12 of D94: the start of a version corrected in place
describe("planStart", () => {
  const first = version("a", "2026-01-01", "2026-10-01");
  const current = version("b", "2026-10-01", "2027-01-01");
  const planned = version("c", "2027-01-01");
  const history = [planned, current, first];

  it("moves the only version anywhere, back or ahead", () => {
    const only = version("a", "2026-12-05");
    expect(planStart([only], only, "2025-01-01")).toEqual({
      limit: null,
      writes: [{ id: "a", validFrom: "2025-01-01" }],
    });
    expect(planStart([only], only, "2027-03-01").writes).toEqual([{ id: "a", validFrom: "2027-03-01" }]);
  });

  it("moves the end of the version before with it, shrinking first", () => {
    expect(planStart(history, current, "2026-09-01").writes).toEqual([
      { id: "a", validTo: "2026-09-01" },
      { id: "b", validFrom: "2026-09-01" },
    ]);
    expect(planStart(history, current, "2026-11-01").writes).toEqual([
      { id: "b", validFrom: "2026-11-01" },
      { id: "a", validTo: "2026-11-01" },
    ]);
  });

  it("stays after the start of the version before and before the next one", () => {
    expect(planStart(history, current, "2026-01-01").limit).toEqual({ side: "after", date: "2026-01-01" });
    expect(planStart(history, current, "2027-01-01").limit).toEqual({ side: "before", date: "2027-01-01" });
    expect(planStart(history, current, "2027-01-01").writes).toEqual([]);
    expect(planStart(history, planned, "2026-10-02").writes).toEqual([
      { id: "b", validTo: "2026-10-02" },
      { id: "c", validFrom: "2026-10-02" },
    ]);
  });

  it("ends at its own end when a gap follows it, never running past it", () => {
    const early = version("a", "2026-01-01", "2026-03-01");
    const late = version("b", "2026-06-01");
    expect(planStart([late, early], early, "2026-04-01").limit).toEqual({ side: "before", date: "2026-03-01" });
    expect(planStart([late, early], early, "2026-03-01").limit).toEqual({ side: "before", date: "2026-03-01" });
    expect(planStart([late, early], early, "2026-02-01").writes).toEqual([{ id: "a", validFrom: "2026-02-01" }]);
  });

  it("is for the version in force, or the planned one when none is, never one that has ended", () => {
    expect(correctableVersion(history, "2026-11-15")?.id).toBe("b");
    expect(correctableVersion([planned, version("x", "2026-08-01", "2026-08-01")], "2026-11-15")?.id).toBe("c");
    expect(correctableVersion([version("x", "2026-12-01", "2026-12-01")], "2026-11-15")).toBeNull();
  });

  it("leaves a gap a gap and skips a version that never was", () => {
    const early = version("a", "2026-01-01", "2026-05-01");
    const late = version("b", "2026-10-01");
    const empty = version("x", "2026-08-01", "2026-08-01");
    expect(planStart([late, empty, early], late, "2026-07-01").writes).toEqual([{ id: "b", validFrom: "2026-07-01" }]);
    expect(planStart([late, empty, early], late, "2026-03-01").writes).toEqual([
      { id: "a", validTo: "2026-03-01" },
      { id: "b", validFrom: "2026-03-01" },
    ]);
  });
});
