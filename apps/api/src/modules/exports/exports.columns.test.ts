import { describe, expect, it } from "vitest";
import { excelDate, objectColumns, safeCell, subscriberColumns } from "./exports.columns.js";

describe("the cells of an export", () => {
  it.each(["=1+1", "+1+cmd|' /C calc'!A0", "-5", "@SUM(A1)"])("keeps %s a text, not a formula", (value) => {
    expect(safeCell(value)).toBe(`'${value}`);
  });

  it("leaves everything else as it is, a phone number too", () => {
    expect(safeCell("+380671234567")).toBe("+380671234567");
    expect(safeCell("Клієнт = 1")).toBe("Клієнт = 1");
    expect(safeCell(-5)).toBe(-5);
    expect(safeCell(null)).toBeNull();
  });

  it("turns a business date into a date of Excel at midnight UTC", () => {
    expect(excelDate("2026-11-02")?.toISOString()).toBe("2026-11-02T00:00:00.000Z");
    expect(excelDate(null)).toBeNull();
  });
});

// D93, К4 і О1: the file goes in the order of the screen, a column of the screen with the columns of Excel under it
describe("the order of the columns of an export", () => {
  const headers = (columns: { header: string }[]) => columns.map((column) => column.header);

  it("follows the standard order of the screen without a choice", () => {
    expect(headers(subscriberColumns())).toEqual([
      "Назва",
      "ЄДРПОУ / ІПН",
      "Створено",
      "ID",
      "Тип",
      "Статус",
      "Програма",
      "Тариф",
      "Активних об'єктів",
      "Об'єктів на ремонті",
      "Усього об'єктів",
      "Менеджер",
    ]);
    expect(headers(objectColumns())).toEqual([
      "Назва",
      "ID клієнта",
      "Клієнт",
      "Програма",
      "Тариф",
      "Власний тариф",
      "Послуги",
      "Модель трекера",
      "IMEI",
      "Статус",
      "Статус з",
      "Дата підключення",
      "Створено",
    ]);
  });

  it("follows the order the person chose, without what they hid", () => {
    expect(headers(subscriberColumns(["manager", "name", "tariff"]))).toEqual([
      "Менеджер",
      "Назва",
      "ЄДРПОУ / ІПН",
      "Програма",
      "Тариф",
    ]);
    expect(headers(objectColumns(["status", "device", "name"]))).toEqual([
      "Статус",
      "Статус з",
      "Модель трекера",
      "IMEI",
      "Назва",
    ]);
  });
});
