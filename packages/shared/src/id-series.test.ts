import { describe, expect, it } from "vitest";
import {
  idSeriesCreateSchema,
  idSeriesUpdateSchema,
  isCodeOrderQuery,
  SUBSCRIBER_TYPE_KEYS,
  SUBSCRIBER_TYPES,
  subscriberCodeOf,
  subscriberCodePartOf,
  subscriberCodeSchema,
  subscriberCodeSortKey,
} from "./id-series.ts";

const PROGRAM_ID = "019a0000-0000-7000-8000-000000000001";
const CODE_TEXT =
  "ID: до 3 латинських літер і число від 4 цифр без нуля на початку, наприклад U10001, або від 2 до 20 латинських літер";

const form = (fields: object = {}) => ({
  name: "Серія",
  programId: PROGRAM_ID,
  rangeFrom: 10_000,
  rangeTo: 19_999,
  nextNumber: 10_000,
  types: ["B2C"],
  ...fields,
});
const problemOf = (fields: object) => idSeriesCreateSchema.safeParse(form(fields)).error?.issues[0]?.message;

describe("a series of ID", () => {
  it("has a label for every type", () => {
    for (const type of SUBSCRIBER_TYPE_KEYS) expect(SUBSCRIBER_TYPES[type]).toBeTruthy();
  });

  it("starts at four digits", () => {
    expect(problemOf({ rangeFrom: 999 })).toBe("Вкажіть номер від 1000");
    expect(problemOf({ rangeFrom: 1_001, nextNumber: 1_001 })).toBeUndefined();
  });

  it("belongs to a program", () => {
    expect(problemOf({ programId: undefined })).toBe("Оберіть програму");
  });

  it("takes up to three Latin letters in front, in capitals", () => {
    expect(idSeriesCreateSchema.parse(form({ prefix: " u " })).prefix).toBe("U");
    expect(idSeriesCreateSchema.parse(form()).prefix).toBe("");
    for (const prefix of ["ABCD", "У", "U1"]) {
      expect(problemOf({ prefix })).toBe("До 3 латинських літер, наприклад U, або нічого");
    }
  });

  it("keeps its letters on a change that does not name them", () => {
    expect(idSeriesUpdateSchema.safeParse({ ...form(), version: 1 }).success).toBe(false);
    expect(idSeriesUpdateSchema.parse({ ...form({ prefix: "" }), version: 1 }).prefix).toBe("");
  });

  it("does not run backwards", () => {
    expect(problemOf({ rangeFrom: 20_000, nextNumber: 20_000 })).toBe("Кінець діапазону раніше за початок");
  });

  it("keeps the next number inside, or one past the end for a series used up", () => {
    expect(problemOf({ nextNumber: 20_000 })).toBeUndefined();
    expect(problemOf({ nextNumber: 20_001 })).toBe("Наступний номер має бути в межах від 10000 до 19999");
    expect(problemOf({ nextNumber: 9_999 })).toBeTruthy();
  });

  it("counts a type once", () => {
    expect(idSeriesCreateSchema.parse(form({ types: ["B2C", "B2C"] })).types).toEqual(["B2C"]);
  });
});

describe("the ID of a client", () => {
  it.each([
    ["1001", "1001"],
    ["F7001", "F7001"],
    ["u10001", "U10001"],
    [" R 1001 ", "R1001"],
    ["ABC123456789012345", "ABC123456789012345"],
    // К13 of D94: letters alone, from 2 to 20
    ["terra group", "TERRAGROUP"],
    ["OK", "OK"],
    ["A".repeat(20), "A".repeat(20)],
  ])("takes %s as %s", (typed, code) => {
    expect(subscriberCodeSchema.parse(typed)).toBe(code);
  });

  it.each([
    "999",
    "F999",
    "ABCD1001",
    "U01001",
    "0123",
    "1001F",
    "У10001",
    "",
    "1234567890123456",
    "ß1001",
    "ı1001",
    "A",
    "A".repeat(21),
    "ТЕРРА",
    "TERRA-GROUP",
    "AB12",
  ])("refuses %s", (typed) => {
    expect(subscriberCodeSchema.safeParse(typed).error?.issues[0]?.message).toBe(CODE_TEXT);
  });

  it("sorts the letters first, then the number by its value", () => {
    const codes = ["F70001", "U10001", "F7001", "1001", "F9001", "5002", "R1001", "F90001"];
    expect(codes.sort((one, other) => (subscriberCodeSortKey(one) < subscriberCodeSortKey(other) ? -1 : 1))).toEqual([
      "1001",
      "5002",
      "F7001",
      "F9001",
      "F70001",
      "F90001",
      "R1001",
      "U10001",
    ]);
    expect(subscriberCodeSortKey("U10001")).toBe("U000000000010001");
  });

  // К13 of D94: an ID of letters alone goes by its letters, after the IDs with a number that begin the same
  it("sorts an ID of letters alone by its letters", () => {
    const codes = ["TERRA", "U10001", "T1001", "F7001", "FA", "1001"];
    expect(codes.sort((one, other) => (subscriberCodeSortKey(one) < subscriberCodeSortKey(other) ? -1 : 1))).toEqual([
      "1001",
      "F7001",
      "FA",
      "T1001",
      "TERRA",
      "U10001",
    ]);
    expect(subscriberCodeSortKey("TERRA")).toBe("TERRA000000000000000");
  });

  it("is what a search query is when it looks like one", () => {
    expect(subscriberCodeOf("u10001")).toBe("U10001");
    expect(subscriberCodeOf("1001")).toBe("1001");
    expect(subscriberCodeOf("Агро")).toBeNull();
    expect(subscriberCodeOf("123")).toBeNull();
    expect(subscriberCodeOf("terra")).toBe("TERRA");
  });

  // D93, К1: any part of an ID, from 3 characters; К13 of D94: letters alone too
  it("is the part of an ID a search query is", () => {
    expect(subscriberCodePartOf("f70")).toBe("F70");
    expect(subscriberCodePartOf("U 100")).toBe("U100");
    expect(subscriberCodePartOf("001")).toBe("001");
    expect(subscriberCodePartOf("U10001")).toBe("U10001");
    expect(subscriberCodePartOf("10")).toBeNull();
    expect(subscriberCodePartOf("Agro")).toBe("AGRO");
    expect(subscriberCodePartOf("ab")).toBeNull();
    expect(subscriberCodePartOf("A".repeat(21))).toBeNull();
    expect(subscriberCodePartOf("Агро1")).toBeNull();
    expect(subscriberCodePartOf("F7-001")).toBeNull();
    expect(subscriberCodePartOf("Sky2 Group")).toBeNull();
    expect(subscriberCodePartOf("Terra Group")).toBe("TERRAGROUP");
  });

  // К13 of D94: a word of Latin letters is found as a part of an ID, but its matches keep the order of names
  it("puts matches in the order of IDs only for a part of one with a digit", () => {
    expect(isCodeOrderQuery("f70")).toBe(true);
    expect(isCodeOrderQuery("0001")).toBe(true);
    expect(isCodeOrderQuery("Agro")).toBe(false);
    expect(isCodeOrderQuery("10")).toBe(false);
    expect(subscriberCodePartOf("1".repeat(16))).toBeNull();
  });
});
