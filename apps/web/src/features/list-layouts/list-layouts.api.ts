import { listLayoutSchema, type LayoutList, type ListLayout } from "@gps_crm/shared";
import { apiGet, apiSend } from "../../lib/api";

export const LIST_LAYOUT_KEY = ["list-layout"];

const pathOf = (list: LayoutList) => `/me/list-layouts/${list}`;

export function fetchListLayout(list: LayoutList, signal?: AbortSignal): Promise<ListLayout> {
  return apiGet(pathOf(list), listLayoutSchema, signal);
}

export function saveListLayout(list: LayoutList, layout: ListLayout): Promise<void> {
  return apiSend("PUT", pathOf(list), layout);
}

export function resetListLayout(list: LayoutList): Promise<void> {
  return apiSend("DELETE", pathOf(list));
}
