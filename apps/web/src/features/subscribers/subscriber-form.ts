import {
  BILLING_MODELS,
  correctableVersion,
  formatMoney,
  periodAfter,
  periodOn,
  seriesCode,
  type IdSeries,
  type Server,
  type SubscriberType,
  type Tariff,
  type TariffVersion,
} from "@gps_crm/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { fetchManagers, MANAGERS_KEY } from "./subscribers.api";

// П25: the name of a tariff repeats by period, so what tells two apart has to be in the list itself (D54). A tariff holds
// for every server of its program (D96, Д6).
export function tariffLabel({ name, billingModel, priceKop }: Tariff): string {
  return `${name}, ${BILLING_MODELS[billingModel].toLowerCase()}, ${formatMoney(priceKop)}`;
}

// A filter lists the tariffs of every program, and a name may repeat between them
export function tariffFilterLabel(tariff: Tariff): string {
  return `${tariff.programName}: ${tariffLabel(tariff)}`;
}

// D96, Д6: the servers an object of the program may stand on
export function serverOptionsOf(servers: Server[] | undefined, programId: string | undefined) {
  return (servers ?? [])
    .filter((server) => server.programId === programId)
    .map((server) => ({ value: server.id, label: server.name, isActive: server.isActive }));
}

// A program with one server leaves nothing to choose
export function onlyServerOf(options: { value: string; isActive: boolean }[]): string | undefined {
  const active = options.filter((option) => option.isActive);
  return active.length === 1 ? active[0]?.value : undefined;
}

export interface CodeOffer {
  code: string;
  seriesName: string;
}

// К2, К10 of D93: the ID the series of the program and the type gives next; none without a series or with one used up
export function offeredCode(
  series: IdSeries[],
  programId: string | undefined,
  type: SubscriberType | undefined,
): CodeOffer | null {
  if (!programId || !type) return null;
  const held = series.find((one) => one.programId === programId && one.types.includes(type));
  if (!held || held.numbersLeft <= 0) return null;
  return { code: seriesCode(held.prefix, held.nextNumber), seriesName: held.name };
}

// П25: the newest version may not have begun yet, so a card shows the one in force and the planned one apart
export function tariffVersionsOf(history: TariffVersion[], today: string) {
  const current = periodOn(history, today);
  const next = periodAfter(history, today);
  return { current, next, earlier: history.filter((version) => version !== current && version !== next) };
}

// К12 of D94: the version «Змінити дату тарифу» corrects, the one the card shows under «Діє з», or the planned first one of
// a client whose tariff has not begun; with a planned change beside it, that one's date is for «Змінити тариф»
export function datedTariffVersion(history: TariffVersion[], today: string) {
  const { current, next } = tariffVersionsOf(history, today);
  return { version: correctableVersion(history, today), hasPlanned: current !== null && next !== null };
}

export function tariffVersionText({
  tariffName,
  billingModel,
}: Pick<TariffVersion, "tariffName" | "billingModel">): string {
  return `${tariffName}, ${BILLING_MODELS[billingModel].toLowerCase()}`;
}

export function tariffOptionsOf(tariffs: Tariff[] | undefined, programId: string | undefined) {
  return (tariffs ?? [])
    .filter((tariff) => tariff.programId === programId)
    .map((tariff) => ({ value: tariff.id, label: tariffLabel(tariff), isActive: tariff.isActive }));
}

// `chosen`: the manager of a card, who may be blocked by now and still has to read as a name
export function useManagerOptions(isEnabled: boolean, chosenId?: string, chosenName?: string) {
  const managers = useQuery({
    queryKey: MANAGERS_KEY,
    queryFn: ({ signal }) => fetchManagers(signal),
    enabled: isEnabled,
  });
  const items = managers.data?.items;
  const options = useMemo(() => {
    const active = (items ?? []).map(({ id, fullName }) => ({ value: id, label: fullName, isActive: true }));
    const isListed = !chosenId || active.some((option) => option.value === chosenId);
    return isListed ? active : [...active, { value: chosenId, label: chosenName ?? chosenId, isActive: false }];
  }, [items, chosenId, chosenName]);
  return { options, isLoading: managers.isPending, hasError: managers.isError && !items };
}
