import type { SubscriberCard } from "@gps_crm/shared";
import { describe, expect, it } from "vitest";
import { subscriberCardActions, type SubscriberCardRights } from "./card-actions";

const TODAY = "2026-12-20";

const ALL_RIGHTS: SubscriberCardRights = {
  canWrite: true,
  canChangeCode: true,
  canChangeStatus: true,
  canArchive: true,
  canDelete: true,
};

const version = (validFrom: string, validTo: string | null = null) => ({
  id: validFrom,
  tariffId: "tariff",
  tariffName: "Базовий",
  programName: "Unitrack",
  serverName: "Сервер 1",
  billingModel: "month" as const,
  priceKop: 15_000,
  validFrom,
  validTo,
});

const card = (fields: Partial<SubscriberCard>): SubscriberCard => ({
  id: "client",
  version: 1,
  code: "U50001",
  type: "B2B",
  name: "Рухавік",
  taxId: null,
  crmUrl: null,
  managerId: "manager",
  managerName: "Менеджер",
  status: "active",
  programId: "unitrack",
  programName: "Unitrack",
  tariffId: "tariff",
  tariffHistory: [version("2026-12-01")],
  graceDays: 0,
  discountKop: 0,
  note: null,
  objectsActive: 0,
  objectsSuspended: 0,
  objectsRepair: 0,
  objectsDisconnected: 0,
  contractValidUntil: null,
  contractCount: 0,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  isArchived: false,
  ...fields,
});

const labels = (actions: { label: string }[]) => actions.map(({ label }) => label);

// D96, М1
describe("the head of a client card", () => {
  it("keeps every change under «Змінити» and the record itself under «Ще»", () => {
    const { edits, more } = subscriberCardActions(ALL_RIGHTS, card({ objectsActive: 2, objectsSuspended: 1 }), TODAY);
    expect(labels(edits)).toEqual([
      "Дані клієнта",
      "Тариф",
      "Дата початку тарифу",
      "ID клієнта",
      "Призупинити об'єкти",
      "Активувати об'єкти",
    ]);
    expect(labels(more)).toEqual(["Архівувати", "Видалити"]);
  });

  it("offers the objects only when there is one to change, and the date only of a version that has one to fix", () => {
    const gone = card({ tariffHistory: [version("2026-12-21", "2026-12-21")] });
    expect(labels(subscriberCardActions(ALL_RIGHTS, gone, TODAY).edits)).toEqual([
      "Дані клієнта",
      "Тариф",
      "ID клієнта",
    ]);
  });

  it("leaves an archived client nothing to change, only to restore or delete", () => {
    const { edits, more } = subscriberCardActions(ALL_RIGHTS, card({ isArchived: true, objectsActive: 1 }), TODAY);
    expect(edits).toEqual([]);
    expect(labels(more)).toEqual(["Відновити", "Видалити"]);
  });

  it("follows the rights of the person", () => {
    const rights = { ...ALL_RIGHTS, canWrite: false, canArchive: false, canDelete: false };
    const { edits, more } = subscriberCardActions(rights, card({ objectsActive: 1 }), TODAY);
    expect(labels(edits)).toEqual(["ID клієнта", "Призупинити об'єкти"]);
    expect(more).toEqual([]);
  });
});
