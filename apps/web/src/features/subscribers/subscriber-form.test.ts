import { type IdSeries, type Server, type Tariff } from "@gps_crm/shared";
import { describe, expect, it } from "vitest";
import {
  datedTariffVersion,
  offeredCode,
  onlyServerOf,
  serverOptionsOf,
  tariffFilterLabel,
  tariffLabel,
  tariffOptionsOf,
  tariffVersionsOf,
} from "./subscriber-form";

const tariff = (id: string, programId: string): Tariff => ({
  id,
  version: 1,
  programId,
  programName: "Програма",
  name: "Тариф",
  billingModel: "month",
  priceKop: 15_000,
  isActive: true,
  archiveBatchId: null,
  isSelected: false,
  clientCount: 0,
  basedOnName: null,
  newerVersionName: null,
});

describe("tariffLabel", () => {
  // D96, Д6: one tariff for every server of the program, so no server in its name
  it("tells two tariffs of one name apart by the period and the price", () => {
    const label = tariffLabel(tariff("a", "p"));
    expect(label).toMatch(/^Тариф, місяць, 150,00/);
    expect(label).not.toContain("Сервер");
  });

  it("names the program in a filter, where every program is listed", () => {
    expect(tariffFilterLabel(tariff("a", "p"))).toMatch(/^Програма: Тариф, місяць/);
  });
});

describe("the server of an object", () => {
  const server = (id: string, programId: string, isActive = true): Server => ({
    id,
    version: 1,
    name: id,
    isActive,
    archiveBatchId: null,
    programId,
    programName: programId,
    url: null,
    costs: null,
  });
  const servers = [server("one", "first"), server("two", "second"), server("old", "second", false)];

  it("offers the servers of the program, a deactivated one marked", () => {
    expect(serverOptionsOf(servers, "second")).toEqual([
      { value: "two", label: "two", isActive: true },
      { value: "old", label: "old", isActive: false },
    ]);
    expect(serverOptionsOf(servers, undefined)).toEqual([]);
  });

  it("takes the only active server of a program, and none of two", () => {
    expect(onlyServerOf(serverOptionsOf(servers, "second"))).toBe("two");
    expect(onlyServerOf([...serverOptionsOf(servers, "second"), { value: "three", isActive: true }])).toBeUndefined();
    expect(onlyServerOf([])).toBeUndefined();
  });
});

describe("tariffOptionsOf", () => {
  const tariffs = [tariff("a", "first"), tariff("b", "second")];

  it("offers only the tariffs of the chosen program", () => {
    expect(tariffOptionsOf(tariffs, "second").map(({ value }) => value)).toEqual(["b"]);
  });

  it("offers nothing before a program is chosen", () => {
    expect(tariffOptionsOf(tariffs, undefined)).toEqual([]);
    expect(tariffOptionsOf(undefined, "first")).toEqual([]);
  });
});

// П3 of the manual test of 05.11.2026: «Змінити тариф» showed the planned version as «Зараз»
describe("tariffVersionsOf", () => {
  const version = (id: string, validFrom: string, validTo: string | null = null) => ({
    id,
    tariffId: id,
    tariffName: id,
    programName: "Програма",
    billingModel: "month" as const,
    priceKop: 10_000,
    validFrom,
    validTo,
  });
  const history = [
    version("planned", "2026-12-01"),
    version("replaced", "2026-11-20", "2026-11-20"),
    version("now", "2026-10-01", "2026-12-01"),
    version("before", "2026-01-01", "2026-10-01"),
  ];

  it("keeps the version in force apart from the planned one", () => {
    const { current, next, earlier } = tariffVersionsOf(history, "2026-11-05");
    expect(current?.id).toBe("now");
    expect(next?.id).toBe("planned");
    expect(earlier.map(({ id }) => id)).toEqual(["replaced", "before"]);
  });

  it("has nothing in force before the first version begins", () => {
    const { current, next } = tariffVersionsOf([version("first", "2026-12-01")], "2026-11-05");
    expect(current).toBeNull();
    expect(next?.id).toBe("first");
  });

  // К12 of D94
  it("gives «Змінити дату тарифу» the version in force, else the planned first one, never an empty one", () => {
    expect(datedTariffVersion(history, "2026-11-05")).toMatchObject({ version: { id: "now" }, hasPlanned: true });
    expect(datedTariffVersion(history, "2026-12-05")).toMatchObject({ version: { id: "planned" }, hasPlanned: false });
    expect(datedTariffVersion([version("first", "2026-12-01")], "2026-11-05")).toMatchObject({
      version: { id: "first" },
      hasPlanned: false,
    });
    expect(datedTariffVersion([version("gone", "2026-11-20", "2026-11-20")], "2026-11-05").version).toBeNull();
  });
});

describe("the ID a new client is offered", () => {
  const series = (fields: Partial<IdSeries>): IdSeries => ({
    id: "s1",
    version: 1,
    name: "Unitrack юрособи",
    programId: "unitrack",
    programName: "Unitrack",
    prefix: "U",
    rangeFrom: 50_001,
    rangeTo: 99_999,
    nextNumber: 50_007,
    types: ["B2B", "B2G"],
    numbersLeft: 49_993,
    ...fields,
  });

  it("is the next number of the series of the program and the type, with its letters", () => {
    expect(offeredCode([series({})], "unitrack", "B2G")).toEqual({ code: "U50007", seriesName: "Unitrack юрособи" });
  });

  it("is none before the program and the type, for another program, or past the end of the series", () => {
    expect(offeredCode([series({})], undefined, "B2B")).toBeNull();
    expect(offeredCode([series({})], "unitrack", undefined)).toBeNull();
    expect(offeredCode([series({})], "forguard", "B2B")).toBeNull();
    expect(offeredCode([series({})], "unitrack", "B2C")).toBeNull();
    expect(offeredCode([series({ numbersLeft: 0, nextNumber: 100_000 })], "unitrack", "B2B")).toBeNull();
  });
});
