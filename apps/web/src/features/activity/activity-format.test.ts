import { describe, expect, it } from "vitest";
import { changeSummary, entityText, formatActivityValue } from "./activity-format";

describe("formatActivityValue", () => {
  it.each([
    [null, "-"],
    [undefined, "-"],
    ["", "-"],
    [true, "Так"],
    [false, "Ні"],
    ["Олена", "Олена"],
    [3, "3"],
    [["a", "b"], '["a","b"]'],
  ])("shows %j as %s", (value, text) => {
    expect(formatActivityValue(value)).toBe(text);
  });

  it.each([
    ["priceKop", 16_000, "160,00 грн"],
    ["costKop", 1_250, "12,50 грн"],
    // Д1 of D96: a free program costs 0, and 0 is a sum, not an empty value
    ["costKop", 0, "0,00 грн"],
    ["validFrom", "2027-03-01", "01.03.2027"],
    ["billingModel", "year", "Рік"],
    ["kind", "tariff", "Тариф"],
    ["sortOrder", 16_000, "16000"],
    ["name", "2027-03-01", "2027-03-01"],
  ])("reads %s the way the screen shows it", (field, value, text) => {
    expect(formatActivityValue(value, field)).toBe(text);
  });

  // Found on staging 20.12.2026: «Дата встановлення» of «Заміна SIM» read 2026-12-20
  it.each([
    ["installedOn", "2026-12-20", "20.12.2026"],
    ["removedOn", "2026-12-21", "21.12.2026"],
    ["validTo", "2027-01-31", "31.01.2027"],
    ["signedOn", "2026-11-05", "05.11.2026"],
    ["validUntil", "2027-12-31", "31.12.2027"],
    ["terminatedOn", "2027-06-30", "30.06.2027"],
    ["connectedOn", "2026-10-01", "01.10.2026"],
    ["statusFrom", "2026-12-01", "01.12.2026"],
  ])("shows the business date %s as the screen does", (field, value, text) => {
    expect(formatActivityValue(value, field)).toBe(text);
  });

  it("leaves a value it cannot read as it was stored", () => {
    expect(formatActivityValue("weekly", "billingModel")).toBe("weekly");
    expect(formatActivityValue("2026-13-01", "installedOn")).toBe("2026-13-01");
  });

  it.each([
    ["paymentMethod", "vchasno", "Рахунок у «Вчасно»"],
    ["paymentMethod", "iban", "IBAN-реквізити"],
    ["ownership", "rented", "Оренда"],
  ])("names %s %s in the people's words", (field, value, text) => {
    expect(formatActivityValue(value, field)).toBe(text);
  });

  // Found on staging 28.11.2026: «Було: suspended», «Стало: active»
  it.each([
    ["object", "suspended", "Призупинений"],
    ["object", "repair", "На ремонті"],
    ["user", "blocked", "Заблокований"],
    ["device", "removed", "На складі"],
    ["sim", "active", "У трекері"],
  ])("names a status of a record of %s by that record: %s", (entityType, value, text) => {
    expect(formatActivityValue(value, "status", entityType)).toBe(text);
  });

  it("leaves a status of a record it has no words for as it was stored", () => {
    expect(formatActivityValue("active", "status", "subscriber")).toBe("active");
    expect(formatActivityValue("active", "status")).toBe("active");
  });
});

describe("entityText", () => {
  it("names the kind and the record", () => {
    expect(entityText({ entityType: "user", entityLabel: "Олена Коваль" })).toBe("Користувач: Олена Коваль");
  });

  it("stands without a name, and without a record at all", () => {
    expect(entityText({ entityType: "user", entityLabel: null })).toBe("Користувач");
    expect(entityText({ entityType: null, entityLabel: null })).toBe("-");
  });
});

describe("changeSummary", () => {
  it("lists the fields in the people's words", () => {
    const changes = [
      { field: "fullName", before: "А", after: "Б" },
      { field: "newField", before: 1, after: 2 },
    ];
    expect(changeSummary({ changes })).toBe("ПІБ, newField");
  });

  it("is empty for a fact without changes", () => {
    expect(changeSummary({ changes: [] })).toBe("-");
  });
});
