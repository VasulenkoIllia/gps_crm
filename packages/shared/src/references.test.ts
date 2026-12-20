import { describe, expect, it } from "vitest";
import { ACTIVITY_ENTITY_TYPES } from "./activity.ts";
import {
  addonCreateSchema,
  currentPrice,
  hasProgramFilter,
  nextPrice,
  programReferenceListQuerySchema,
  referenceListQuerySchema,
  REFERENCE_ENTITY_TYPES,
  REFERENCE_KINDS,
  serverCreateSchema,
  simpleReferenceInputSchema,
  SIMPLE_REFERENCE_KINDS,
  tariffCreateSchema,
} from "./references.ts";

const PROGRAM_ID = "019a0000-0000-7000-8000-000000000001";
const SERVER_ID = "019a0000-0000-7000-8000-000000000002";

const HISTORY = [
  { id: "1", amountKop: 15_000, validFrom: "2026-01-01" },
  { id: "2", amountKop: 10_000, validFrom: "2026-11-01" },
  { id: "3", amountKop: 20_000, validFrom: "2027-01-01" },
];

describe("the list query", () => {
  // D96, Д3: the rows of servers and tariffs belong to one program, the rest have none to filter by
  it("takes a program for servers and tariffs alone", () => {
    expect(REFERENCE_KINDS.filter(hasProgramFilter)).toEqual(["servers", "tariffs"]);
    expect(programReferenceListQuerySchema.parse({ programId: PROGRAM_ID })).toMatchObject({ programId: PROGRAM_ID });
    expect(programReferenceListQuerySchema.safeParse({ programId: "abc" }).success).toBe(false);
    expect(referenceListQuerySchema.safeParse({ programId: PROGRAM_ID }).success).toBe(false);
  });
});

describe("reference contracts", () => {
  it("names every kind in the journal", () => {
    for (const kind of REFERENCE_KINDS) {
      expect(ACTIVITY_ENTITY_TYPES[REFERENCE_ENTITY_TYPES[kind]]).toBeTruthy();
    }
  });

  it("keeps the simple kinds among all kinds", () => {
    expect(REFERENCE_KINDS).toEqual(expect.arrayContaining([...SIMPLE_REFERENCE_KINDS]));
  });

  it("turns an empty note into no note, and a place in the list defaults to the start", () => {
    expect(simpleReferenceInputSchema.parse({ name: " Назва ", note: "  " })).toEqual({
      name: "Назва",
      note: null,
      sortOrder: 0,
    });
  });

  it("refuses a name of spaces and an unknown key", () => {
    expect(simpleReferenceInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(simpleReferenceInputSchema.safeParse({ name: "Назва", extra: 1 }).success).toBe(false);
  });

  it("takes a server address only over http or https, and none at all", () => {
    const server = { programId: PROGRAM_ID, name: "Сервер 1" };
    expect(serverCreateSchema.parse({ ...server, url: "" }).url).toBeNull();
    expect(serverCreateSchema.safeParse({ ...server, url: "https://server.example" }).success).toBe(true);
    expect(serverCreateSchema.safeParse({ ...server, url: "ftp://server.example" }).success).toBe(false);
    expect(serverCreateSchema.safeParse({ ...server, url: "javascript:alert(1)" }).success).toBe(false);
  });

  // D96, Д6: a tariff belongs to its program, the server is the object's
  it("takes a tariff without a server, and refuses one with it", () => {
    const tariff = { programId: PROGRAM_ID, name: "Тариф 1", billingModel: "month", priceKop: 10_000 };
    expect(tariffCreateSchema.safeParse(tariff).success).toBe(true);
    expect(tariffCreateSchema.safeParse({ ...tariff, serverId: SERVER_ID }).success).toBe(false);
  });

  // Д1 of D96: a free tariff is 0, a cost of a free program too
  it("takes a price from 0, in whole kopecks", () => {
    const tariff = { programId: PROGRAM_ID, name: "Тариф 1", billingModel: "month" };
    expect(tariffCreateSchema.safeParse({ ...tariff, priceKop: 0 }).success).toBe(true);
    expect(tariffCreateSchema.safeParse({ ...tariff, priceKop: -1 }).error?.issues[0]?.message).toBe(
      "Вкажіть суму в гривнях, наприклад 150 або 150,50",
    );
    expect(tariffCreateSchema.safeParse({ ...tariff, priceKop: 10.5 }).success).toBe(false);
    const server = { programId: PROGRAM_ID, name: "Сервер 1", firstCost: { amountKop: 0, validFrom: "2026-12-20" } };
    expect(serverCreateSchema.parse(server).firstCost?.amountKop).toBe(0);
  });

  it("wants at least one program for an addon", () => {
    const addon = { name: "Послуга 1", price: { amountKop: 15_000, validFrom: "2026-11-01" } };
    expect(addonCreateSchema.safeParse({ ...addon, programIds: [] }).success).toBe(false);
    expect(addonCreateSchema.safeParse({ ...addon, programIds: [PROGRAM_ID] }).success).toBe(true);
  });
});

describe("the price in force", () => {
  it("is the last one that has started", () => {
    expect(currentPrice(HISTORY, "2026-10-31")?.amountKop).toBe(15_000);
    expect(currentPrice(HISTORY, "2026-11-01")?.amountKop).toBe(10_000);
    expect(currentPrice(HISTORY, "2027-01-01")?.amountKop).toBe(20_000);
  });

  it("does not exist before the first date, and a future price does not count yet", () => {
    expect(currentPrice(HISTORY, "2025-12-31")).toBeNull();
    expect(currentPrice([], "2026-11-01")).toBeNull();
  });

  it("gives way to the next planned one", () => {
    expect(nextPrice(HISTORY, "2026-11-15")?.amountKop).toBe(20_000);
    expect(nextPrice(HISTORY, "2027-01-01")).toBeNull();
  });
});
