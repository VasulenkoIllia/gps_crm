import type { ObjectCard } from "@gps_crm/shared";
import { actionsOn } from "../../ui";

export const OBJECT_CARD_FORMS = ["status", "tariff", "server", "payer", "edit", "deviceEdit", "device"] as const;
export type ObjectCardForm = (typeof OBJECT_CARD_FORMS)[number];
export type ObjectRecordAction = "archive" | "restore" | "delete";

// What the person may do with this object now: the rules of the card and its tabs (objects.md)
export interface ObjectCardRights {
  canChangeStatus: boolean;
  canChangeTerms: boolean;
  canEditDevice: boolean;
  canReplaceDevice: boolean;
  canArchive: boolean;
  canDelete: boolean;
}

// D96, М1: every change of the card under one «Змінити», and «Ще» keeps the record itself
export function objectCardActions(rights: ObjectCardRights, card: ObjectCard) {
  const isLive = !card.isArchived;
  const hasDevice = card.device !== null;
  return {
    edits: actionsOn<ObjectCardForm>([
      { key: "status", label: "Статус", isOn: rights.canChangeStatus },
      { key: "tariff", label: "Тариф", isOn: rights.canChangeTerms },
      // D96, Д6: the server is the object's, not the tariff's
      { key: "server", label: "Сервер", isOn: rights.canChangeTerms },
      { key: "payer", label: "Платник", isOn: rights.canChangeTerms },
      { key: "edit", label: "Назва й примітка", isOn: rights.canChangeTerms },
      // О7 (D96): a model put down wrong is put right from here, in the form of «Обладнання та SIM»
      { key: "deviceEdit", label: "Дані трекера", isOn: rights.canEditDevice && hasDevice },
      { key: "device", label: "Заміна трекера", isOn: rights.canReplaceDevice && hasDevice },
    ]),
    more: actionsOn<ObjectRecordAction>([
      { key: "archive", label: "Архівувати", isOn: rights.canArchive && isLive && card.status === "disconnected" },
      { key: "restore", label: "Відновити", isOn: rights.canArchive && !isLive },
      { key: "delete", label: "Видалити", isOn: rights.canDelete && isLive },
    ]),
  };
}
