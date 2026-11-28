import { describe, expect, it } from "vitest";
import { exportRequestSchema } from "./exports.ts";
import {
  defaultListLayout,
  isDefaultListLayout,
  LIST_COLUMNS,
  LIST_LAYOUT_SCHEMAS,
  moveListColumn,
  resolveListLayout,
  visibleListColumns,
} from "./list-layouts.ts";

const ORDER = ["a", "b", "c", "d"];

describe("the view of a list", () => {
  it.each([
    ["a column to the right takes the place of the target", "a", "c", ["b", "c", "a", "d"]],
    ["a column to the left takes the place of the target", "d", "b", ["a", "d", "b", "c"]],
    ["a neighbour swaps", "b", "c", ["a", "c", "b", "d"]],
    ["a column dropped on itself stays", "b", "b", ORDER],
    ["an unknown column changes nothing", "x", "b", ORDER],
  ])("moves: %s", (_case, moved, target, expected) => {
    expect(moveListColumn(ORDER, moved, target)).toEqual(expected);
  });

  it("gives the standard view without a saved one", () => {
    expect(resolveListLayout("objects", null)).toEqual({ order: [...LIST_COLUMNS.objects], hidden: [] });
    expect(isDefaultListLayout("objects", defaultListLayout("objects"))).toBe(true);
  });

  it("drops a lost column, puts a new one last and shown, and never hides the name", () => {
    const layout = resolveListLayout("subscribers", {
      order: ["manager", "gone", "name", "manager"],
      hidden: ["gone", "name", "type"],
    });
    expect(layout.order).toEqual(["manager", "name", "createdAt", "code", "type", "status", "tariff", "objects"]);
    expect(layout.hidden).toEqual(["type"]);
    expect(visibleListColumns(layout)).toEqual(["manager", "name", "createdAt", "code", "status", "tariff", "objects"]);
    expect(isDefaultListLayout("subscribers", layout)).toBe(false);
  });

  it("knows a moved or a hidden column is no standard view", () => {
    const standard = defaultListLayout("subscribers");
    expect(isDefaultListLayout("subscribers", { ...standard, hidden: ["type"] })).toBe(false);
    expect(
      isDefaultListLayout("subscribers", { ...standard, order: moveListColumn(standard.order, "type", "name") }),
    ).toBe(false);
  });

  it("takes only the columns of its list, once each, with the name in sight", () => {
    const schema = LIST_LAYOUT_SCHEMAS.objects;
    expect(schema.safeParse({ order: ["status", "name"], hidden: ["device"] }).success).toBe(true);
    expect(schema.safeParse({ order: ["manager"], hidden: [] }).success).toBe(false);
    expect(schema.safeParse({ order: ["status", "status"], hidden: [] }).success).toBe(false);
    expect(schema.safeParse({ order: [], hidden: ["name"] }).success).toBe(false);
  });
});

describe("the columns of an export", () => {
  const base = { filters: {} };

  it("takes the columns of the screen of its list, and goes without them", () => {
    const chosen = exportRequestSchema.parse({ ...base, entity: "objects", columns: ["status", "name"] });
    expect(chosen).toMatchObject({ columns: ["status", "name"] });
    expect(exportRequestSchema.parse({ ...base, entity: "subscribers" })).not.toHaveProperty("columns");
  });

  it.each([
    ["a column of another list", { entity: "subscribers", columns: ["device"] }],
    ["a column twice", { entity: "objects", columns: ["name", "name"] }],
    ["no column at all", { entity: "objects", columns: [] }],
    ["columns of a list without a view", { entity: "devices", columns: ["name"] }],
  ])("refuses %s", (_case, request) => {
    expect(exportRequestSchema.safeParse({ ...base, ...request }).success).toBe(false);
  });
});
