import { LIST_COLUMNS } from "@gps_crm/shared";
import { describe, expect, it } from "vitest";
import { OBJECT_COLUMNS } from "../objects/object-columns";
import { SUBSCRIBER_COLUMNS } from "../subscribers/SubscribersPage";

// A column of the screen without its key in LIST_COLUMNS would vanish from the table, a key without its column would
// still go to Excel: the two lists are one (D93, К4, О1)
describe("the columns of the lists a person arranges", () => {
  it.each([
    ["subscribers", SUBSCRIBER_COLUMNS],
    ["objects", OBJECT_COLUMNS],
  ] as const)("on the screen of %s are the columns of the view, in the standard order", (list, columns) => {
    expect(columns.map((column) => column.key)).toEqual(LIST_COLUMNS[list]);
  });
});
