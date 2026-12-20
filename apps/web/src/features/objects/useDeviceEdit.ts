import type { DeviceCard, ObjectCard } from "@gps_crm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { App } from "antd";
import { useRef, useState } from "react";
import { errorMessage } from "../../ui";
import { deviceKey, fetchDevice } from "../equipment/equipment.api";

// О7 (D96): the form of a tracker sends back its whole record with the version (D59), and the card of the object
// carries neither, so the record comes fresh when the form opens: a version kept since an earlier look would be refused
export function useDeviceEdit(device: ObjectCard["device"], onReady: () => void) {
  const client = useQueryClient();
  const { message } = App.useApp();
  const [row, setRow] = useState<DeviceCard | null>(null);
  const isLoading = useRef(false);

  async function open() {
    if (!device || isLoading.current) return;
    isLoading.current = true;
    // A retry on a bad network takes seconds, and the menu is closed by then
    const hideLoading = message.loading("Завантажую дані трекера", 0);
    try {
      const fresh = await client.query({
        queryKey: deviceKey(device.id),
        queryFn: ({ signal }) => fetchDevice(device.id, signal),
        staleTime: 0,
      });
      setRow(fresh);
      onReady();
    } catch (error) {
      void message.error(errorMessage(error));
    } finally {
      hideLoading();
      isLoading.current = false;
    }
  }

  return { row, open };
}
