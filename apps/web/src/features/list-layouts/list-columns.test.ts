import { describe, expect, it } from "vitest";
import type { DataTableColumn } from "../../ui";
import { arrangeColumns, columnChoices, toggleColumn } from "./list-columns";

interface Row {
  id: string;
}

const COLUMNS: DataTableColumn<Row>[] = [
  { key: "name", title: "Назва" },
  { key: "status", title: "Статус" },
  { key: "manager", title: "Менеджер" },
];
const LAYOUT = { order: ["status", "name", "manager"], hidden: ["manager"] };

describe("the columns of a list in the view of a person", () => {
  it("puts the columns in their order without the hidden ones, and the name first on a phone", () => {
    expect(arrangeColumns(COLUMNS, LAYOUT).map((column) => column.key)).toEqual(["status", "name"]);
    expect(arrangeColumns(COLUMNS, LAYOUT, true).map((column) => column.key)).toEqual(["name", "status"]);
  });

  it("lists every column in the order, the hidden ones unchecked and the name locked", () => {
    expect(columnChoices(COLUMNS, LAYOUT)).toEqual([
      { key: "status", label: "Статус", isShown: true, isLocked: false },
      { key: "name", label: "Назва", isShown: true, isLocked: true },
      { key: "manager", label: "Менеджер", isShown: false, isLocked: false },
    ]);
  });

  it("hides and shows a column, and never hides the name", () => {
    expect(toggleColumn(LAYOUT, "status", false).hidden).toEqual(["manager", "status"]);
    expect(toggleColumn(LAYOUT, "manager", true).hidden).toEqual([]);
    expect(toggleColumn(LAYOUT, "name", false).hidden).toEqual(["manager"]);
  });
});
