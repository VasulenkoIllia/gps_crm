import { OBJECT_STATUS_META, type ObjectStatus } from "@gps_crm/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { simSourceInput, type SimSourceValues } from "../equipment/sim-source";
import { useReferenceOptions } from "../references/references.api";
import { fetchPayers, payersKey } from "../subscribers/subscribers.api";

export interface ObjectCreateValues extends SimSourceValues {
  name?: string;
  subscriberId?: string;
  payerId?: string;
  hasOwnTariff?: boolean;
  programId?: string;
  tariffId?: string;
  ownTariffFrom?: string;
  serverId?: string;
  addons?: object[];
  sensors?: { serialNo: string; installedOn: string }[];
  note?: string;
  // П28: they go after the object is made, one request each, and never into the input of the object (ObjectCreateDrawer)
  files?: File[];
}

// `subscriberId`: from the card of a client, where the form has no field for it
export function toObjectInput(values: ObjectCreateValues, subscriberId: string | undefined): object {
  const {
    hasOwnTariff,
    programId,
    tariffId,
    ownTariffFrom,
    addons,
    sensors,
    note,
    simSource,
    sim,
    clientSim,
    ...fields
  } = values;
  return {
    ...fields,
    // О6 of D96: one of ours or the client's
    ...simSourceInput({ simSource, sim, clientSim }),
    subscriberId: subscriberId ?? values.subscriberId,
    ownTariff: hasOwnTariff ? { programId, tariffId, validFrom: ownTariffFrom } : undefined,
    addons: addons ?? [],
    sensors: (sensors ?? []).map(({ serialNo, installedOn }) => ({ sensor: { serialNo }, installedOn })),
    note: note || null,
  };
}

export function usePayerOptions(subscriberId: string | undefined, isEnabled: boolean) {
  const payers = useQuery({
    queryKey: payersKey(subscriberId ?? ""),
    queryFn: ({ signal }) => fetchPayers(subscriberId ?? "", signal),
    enabled: isEnabled && subscriberId !== undefined,
  });
  const items = payers.data?.items;
  const options = useMemo(
    () => (items ?? []).map(({ id, name, isArchived }) => ({ value: id, label: name, isActive: !isArchived })),
    [items],
  );
  return { options, isLoading: payers.isLoading, hasError: payers.isError && !items };
}

// objects.md П24: a service belongs to the programs it was made for
export function useAddonOptions(programId: string | undefined, isEnabled: boolean) {
  const addons = useReferenceOptions("addons", isEnabled);
  const options = useMemo(
    () =>
      (addons.items ?? [])
        .filter(({ programs }) => programs.some((program) => program.id === programId))
        .map(({ id, name, isActive }) => ({ value: id, label: name, isActive })),
    [addons.items, programId],
  );
  return { options, isLoading: addons.isLoading, hasError: addons.hasError };
}

// «Додати послугу» puts in a row with no value at all: an empty row is no repeat, and the row asks for its service itself
export function refuseRepeatedAddon(_: unknown, rows: ({ addonId?: string } | undefined)[] | undefined): Promise<void> {
  const chosen = (rows ?? []).flatMap((row) => (row?.addonId ? [row.addonId] : []));
  if (new Set(chosen).size === chosen.length) return Promise.resolve();
  return Promise.reject(new Error("Ця послуга вже є в списку"));
}

// The day a status starts reads as the status itself, «Активний з»: a manager took «Статус діє з» for something else
export function statusFromLabel(status: ObjectStatus | undefined): string {
  return status ? `${OBJECT_STATUS_META[status].label} з` : "Діє з";
}
