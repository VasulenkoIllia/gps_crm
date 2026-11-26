import { z } from "zod";
import type { PermissionKey } from "./permissions.ts";

// The columns of the lists a person arranges for themselves (D93, К4, О1), in the standard order of the screen. The
// keys are those of the table on the screen and of the groups of columns in Excel: an export follows the same order.
export const LIST_COLUMNS = {
  subscribers: ["name", "createdAt", "code", "type", "status", "tariff", "objects", "manager"],
  objects: ["name", "subscriber", "program", "tariff", "device", "status", "connectedOn", "createdAt"],
} as const;

export type LayoutList = keyof typeof LIST_COLUMNS;
export type ListColumnKey<L extends LayoutList> = (typeof LIST_COLUMNS)[L][number];
export type SubscriberColumnKey = ListColumnKey<"subscribers">;
export type ObjectColumnKey = ListColumnKey<"objects">;

export const LAYOUT_LISTS = Object.keys(LIST_COLUMNS) as LayoutList[];

// Who sees the list arranges it
export const LIST_LAYOUT_PERMISSIONS = {
  subscribers: "subscribers.read",
  objects: "objects.read",
} as const satisfies Record<LayoutList, PermissionKey>;

// The column with the link to the card stays on the screen whatever else is hidden
export const ALWAYS_SHOWN_COLUMN = "name";

export interface ListLayout {
  order: string[];
  hidden: string[];
}

const noRepeats = (keys: readonly string[]) => new Set(keys).size === keys.length;

function layoutSchemaOf<L extends LayoutList>(list: L) {
  const columns = LIST_COLUMNS[list];
  const key = z.enum(columns);
  return z.strictObject({
    order: z.array(key).max(columns.length).refine(noRepeats, "Колонка повторюється"),
    hidden: z
      .array(key)
      .max(columns.length)
      .refine(noRepeats, "Колонка повторюється")
      .refine((keys) => !keys.includes(ALWAYS_SHOWN_COLUMN), "Колонку «Назва» не можна сховати"),
  });
}

export const LIST_LAYOUT_SCHEMAS = {
  subscribers: layoutSchemaOf("subscribers"),
  objects: layoutSchemaOf("objects"),
} as const;

// The answer of the server: not strict, so a field it gains later does not break a page loaded before
export const listLayoutSchema = z.object({ order: z.array(z.string()), hidden: z.array(z.string()) });

export function defaultListLayout(list: LayoutList): ListLayout {
  return { order: [...LIST_COLUMNS[list]], hidden: [] };
}

// A saved layout against the columns the list has today: a key the list lost is dropped, a column it gained goes last
// and shows, the name never hides. Every column once, in the order of the person.
export function resolveListLayout(list: LayoutList, saved: ListLayout | null): ListLayout {
  const known: readonly string[] = LIST_COLUMNS[list];
  if (!saved) return defaultListLayout(list);
  const kept = [...new Set(saved.order)].filter((key) => known.includes(key));
  const order = [...kept, ...known.filter((key) => !kept.includes(key))];
  const hidden = order.filter((key) => saved.hidden.includes(key) && key !== ALWAYS_SHOWN_COLUMN);
  return { order, hidden };
}

export function visibleListColumns(layout: ListLayout): string[] {
  return layout.order.filter((key) => !layout.hidden.includes(key));
}

export function isDefaultListLayout(list: LayoutList, layout: ListLayout): boolean {
  const standard: readonly string[] = LIST_COLUMNS[list];
  return layout.hidden.length === 0 && layout.order.every((key, index) => key === standard[index]);
}

// A column dropped on another takes its place, and the ones between shift by one towards where it came from
export function moveListColumn(order: string[], moved: string, target: string): string[] {
  const from = order.indexOf(moved);
  const to = order.indexOf(target);
  if (from < 0 || to < 0 || from === to) return order;
  const next = order.filter((key) => key !== moved);
  next.splice(to, 0, moved);
  return next;
}
