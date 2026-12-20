import type { RowAction } from "./RowActions";

export type ListedAction<K extends string> = RowAction<K> & { isOn: boolean };

// A menu offers only what the person may do now: the server refuses the rest all the same
export function actionsOn<K extends string>(actions: ListedAction<K>[]): RowAction<K>[] {
  return actions.filter(({ isOn }) => isOn).map(({ key, label }) => ({ key, label }));
}
