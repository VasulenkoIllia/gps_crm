import { ALWAYS_SHOWN_COLUMN, visibleListColumns, type ListLayout } from "@gps_crm/shared";
import type { ColumnChoice, DataTableColumn } from "../../ui";

// The columns of the screen in the order of the person, without the ones they hid. On a phone the first column is
// pinned (05-ui-standard.md §5.8), so there the name goes first: the pinned column tells the rows apart.
export function arrangeColumns<T>(
  columns: DataTableColumn<T>[],
  layout: ListLayout,
  isNameFirst = false,
): DataTableColumn<T>[] {
  const byKey = new Map(columns.map((column) => [String(column.key), column]));
  const keys = visibleListColumns(layout);
  const ordered = isNameFirst ? [ALWAYS_SHOWN_COLUMN, ...keys.filter((key) => key !== ALWAYS_SHOWN_COLUMN)] : keys;
  return ordered.flatMap((key) => byKey.get(key) ?? []);
}

// What the menu «Колонки» lists, in the order of the screen with the hidden ones in their places
export function columnChoices<T>(columns: DataTableColumn<T>[], layout: ListLayout): ColumnChoice[] {
  // The titles of these lists are plain words
  const labels = new Map(
    columns.map((column) => [String(column.key), typeof column.title === "string" ? column.title : String(column.key)]),
  );
  return layout.order.flatMap((key) => {
    const label = labels.get(key);
    if (label === undefined) return [];
    return [{ key, label, isShown: !layout.hidden.includes(key), isLocked: key === ALWAYS_SHOWN_COLUMN }];
  });
}

export function toggleColumn(layout: ListLayout, key: string, isShown: boolean): ListLayout {
  const hidden = layout.hidden.filter((hiddenKey) => hiddenKey !== key);
  return { ...layout, hidden: isShown || key === ALWAYS_SHOWN_COLUMN ? hidden : [...hidden, key] };
}
