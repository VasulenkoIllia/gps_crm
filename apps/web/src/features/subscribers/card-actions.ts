import type { SubscriberCard } from "@gps_crm/shared";
import { actionsOn } from "../../ui";
import { datedTariffVersion } from "./subscriber-form";

export const SUBSCRIBER_CARD_FORMS = ["edit", "tariff", "tariffDate", "code", "suspend", "activate"] as const;
export type SubscriberCardForm = (typeof SUBSCRIBER_CARD_FORMS)[number];
export type SubscriberRecordAction = "archive" | "restore" | "delete";

export interface SubscriberCardRights {
  canWrite: boolean;
  canChangeCode: boolean;
  canChangeStatus: boolean;
  canArchive: boolean;
  canDelete: boolean;
}

// D96, М1: every change of the card under one «Змінити», and «Ще» keeps the record itself
export function subscriberCardActions(rights: SubscriberCardRights, card: SubscriberCard, today: string) {
  const isLive = !card.isArchived;
  const canWrite = rights.canWrite && isLive;
  const canChangeStatus = rights.canChangeStatus && isLive;
  const hasDatedTariff = datedTariffVersion(card.tariffHistory, today).version !== null;
  return {
    edits: actionsOn<SubscriberCardForm>([
      { key: "edit", label: "Дані клієнта", isOn: canWrite },
      { key: "tariff", label: "Тариф", isOn: canWrite },
      { key: "tariffDate", label: "Дата початку тарифу", isOn: canWrite && hasDatedTariff },
      { key: "code", label: "ID клієнта", isOn: rights.canChangeCode && isLive },
      // К11 (D93): all the objects of the client at once, when there is one to change
      { key: "suspend", label: "Призупинити об'єкти", isOn: canChangeStatus && card.objectsActive > 0 },
      { key: "activate", label: "Активувати об'єкти", isOn: canChangeStatus && card.objectsSuspended > 0 },
    ]),
    more: actionsOn<SubscriberRecordAction>([
      { key: "archive", label: "Архівувати", isOn: rights.canArchive && isLive },
      { key: "restore", label: "Відновити", isOn: rights.canArchive && !isLive },
      { key: "delete", label: "Видалити", isOn: rights.canDelete },
    ]),
  };
}
