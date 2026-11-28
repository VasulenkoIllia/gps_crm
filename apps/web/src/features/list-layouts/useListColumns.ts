import {
  defaultListLayout,
  isDefaultListLayout,
  moveListColumn,
  resolveListLayout,
  type LayoutList,
  type ListLayout,
} from "@gps_crm/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App, Grid } from "antd";
import { useCallback, useMemo } from "react";
import { errorMessage, type ColumnsButtonProps, type DataTableColumn } from "../../ui";
import { fetchListLayout, LIST_LAYOUT_KEY, resetListLayout, saveListLayout } from "./list-layouts.api";
import { arrangeColumns, columnChoices, toggleColumn } from "./list-columns";

const SAVE_FAILED = "Не вдалося зберегти вигляд списку";

interface ListColumns<T> {
  // Until the view of the person is here the list waits for it: the standard one first would jump under the eye
  isLoading: boolean;
  columns: DataTableColumn<T>[];
  // The columns of the screen in their order: the export follows them
  visibleKeys: string[];
  onColumnMove: ((moved: string, target: string) => void) | undefined;
  button: ColumnsButtonProps;
}

// D93, К4 і О1: the order and the hidden columns of a list, each person their own, kept on the server. A change shows at
// once; the saves of one list go one after another, and the last one settled reads the view back from the server.
export function useListColumns<T>(list: LayoutList, columns: DataTableColumn<T>[]): ListColumns<T> {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const isPhone = Grid.useBreakpoint().md === false;
  const queryKey = [...LIST_LAYOUT_KEY, list];
  const mutationKey = [...LIST_LAYOUT_KEY, "save", list];

  // The usual freshness, not forever: a view changed on another device comes with the next visit to the list
  const saved = useQuery({ queryKey, queryFn: ({ signal }) => fetchListLayout(list, signal) });
  const save = useMutation({
    mutationKey,
    scope: { id: mutationKey.join(":") },
    mutationFn: (next: ListLayout | null) => (next ? saveListLayout(list, next) : resetListLayout(list)),
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListLayout>(queryKey);
      queryClient.setQueryData(queryKey, next ?? defaultListLayout(list));
      return { previous };
    },
    // A later change on its way carries the whole view, this one included: only the last failure is a failure
    onError: (error, _next, context) => {
      if (queryClient.isMutating({ mutationKey }) !== 1) return;
      void message.error(`${SAVE_FAILED}: ${errorMessage(error)}`);
      queryClient.setQueryData(queryKey, context?.previous);
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey }) === 1) void queryClient.invalidateQueries({ queryKey });
    },
  });

  const layout = useMemo(() => resolveListLayout(list, saved.data ?? null), [list, saved.data]);
  const arranged = useMemo(() => arrangeColumns(columns, layout, isPhone), [columns, layout, isPhone]);
  // Only over the view of the person: before it came, a save would put the standard one in its place. A later reading
  // that failed leaves the one already here, and that one is still theirs.
  const isEditable = saved.data !== undefined;
  const { mutate } = save;
  const change = useCallback(
    (next: ListLayout | null) => {
      if (isEditable) mutate(next);
    },
    [isEditable, mutate],
  );
  const moveColumn = useCallback(
    (moved: string, target: string) => change({ ...layout, order: moveListColumn(layout.order, moved, target) }),
    [layout, change],
  );

  return {
    isLoading: saved.isPending,
    columns: arranged,
    // What the screen shows, the name first on a phone included: the file follows the screen
    visibleKeys: arranged.map((column) => String(column.key)),
    onColumnMove: isEditable ? moveColumn : undefined,
    button: {
      choices: columnChoices(columns, layout),
      isDefault: isDefaultListLayout(list, layout),
      isLoading: saved.isPending,
      error: isEditable ? null : saved.error,
      onRetry: () => void saved.refetch(),
      onToggle: (key, isShown) => change(toggleColumn(layout, key, isShown)),
      onReset: () => change(null),
    },
  };
}
