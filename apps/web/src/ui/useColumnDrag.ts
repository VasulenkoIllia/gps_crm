import type { TableColumnType } from "antd";
import { useCallback, useRef, type DragEvent } from "react";

export type ColumnMove = (moved: string, target: string) => void;

// Its own type, not text: a header let go over the search field must not type its key there
const DRAG_TYPE = "application/x-gps-crm-column";
const DROP_CLASS = "table-column-drop";

// A header dragged onto another takes its place (D93, К4, О1). The mouse of a computer only: on a phone the table
// scrolls sideways under the finger, and the order comes from the computer. The mark of the place is put on the header
// by hand, not through state: a state would draw the whole table again at every header the mouse crosses.
export function useColumnDrag<T>(onColumnMove: ColumnMove | undefined) {
  const dragged = useRef<string | null>(null);
  const marked = useRef<HTMLElement | null>(null);

  const mark = useCallback((header: HTMLElement | null) => {
    if (marked.current === header) return;
    marked.current?.classList.remove(DROP_CLASS);
    header?.classList.add(DROP_CLASS);
    marked.current = header;
  }, []);

  return useCallback(
    (columns: TableColumnType<T>[]): TableColumnType<T>[] => {
      if (!onColumnMove) return columns;
      return columns.map((column) => {
        const key = String(column.key);
        const handlers = {
          draggable: true,
          onDragStart: (event: DragEvent<HTMLElement>) => {
            dragged.current = key;
            event.dataTransfer.effectAllowed = "move";
            // Firefox starts no drag without data
            event.dataTransfer.setData(DRAG_TYPE, key);
          },
          onDragOver: (event: DragEvent<HTMLElement>) => {
            if (!dragged.current || dragged.current === key) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            mark(event.currentTarget);
          },
          // Moving over the text inside the header is no leaving it; the next header marks itself on its own
          onDragLeave: (event: DragEvent<HTMLElement>) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            if (marked.current === event.currentTarget) mark(null);
          },
          onDrop: (event: DragEvent<HTMLElement>) => {
            event.preventDefault();
            const moved = dragged.current;
            dragged.current = null;
            mark(null);
            if (moved && moved !== key) onColumnMove(moved, key);
          },
          onDragEnd: () => {
            dragged.current = null;
            mark(null);
          },
        };
        // A new object every time: antd wraps the click of a sortable header into the object it gets back
        return { ...column, onHeaderCell: () => ({ ...handlers }) };
      });
    },
    [onColumnMove, mark],
  );
}
