import type { ObjectCard } from "@gps_crm/shared";
import { describe, expect, it } from "vitest";
import { objectCardActions, type ObjectCardRights } from "./card-actions";

const ALL_RIGHTS: ObjectCardRights = {
  canChangeStatus: true,
  canChangeTerms: true,
  canEditDevice: true,
  canReplaceDevice: true,
  canArchive: true,
  canDelete: true,
};

const tariff = {
  tariffId: "tariff",
  tariffName: "Базовий",
  programId: "unitrack",
  programName: "Unitrack",
  billingModel: "month" as const,
  priceKop: 15_000,
  isOwn: false,
};

const card = (fields: Partial<ObjectCard>): ObjectCard => ({
  id: "object",
  version: 1,
  name: "Вантажівка",
  subscriberId: "client",
  subscriberCode: "U50001",
  subscriberName: "Рухавік",
  subscriberProgramId: "unitrack",
  status: "active",
  statusFrom: "2026-12-01",
  connectedOn: "2026-12-01",
  disconnectedOn: null,
  disconnectReasonName: null,
  serverId: "server",
  serverName: "Сервер 1",
  tariff,
  nextTariff: null,
  payerId: "payer",
  payerName: "Рухавік",
  payerFrom: "2026-12-01",
  addons: [],
  device: {
    id: "device",
    imei: "490154203237518",
    modelName: "FMB920",
    installedOn: "2026-12-01",
    contractorName: null,
  },
  sim: null,
  clientSim: null,
  sensors: [],
  note: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  isArchived: false,
  ...fields,
});

const labels = (actions: { label: string }[]) => actions.map(({ label }) => label);

// D96, М1 and О7
describe("the head of an object card", () => {
  it("keeps every change under «Змінити», the tracker with them, and the record itself under «Ще»", () => {
    const { edits, more } = objectCardActions(ALL_RIGHTS, card({}));
    expect(labels(edits)).toEqual([
      "Статус",
      "Тариф",
      "Сервер",
      "Платник",
      "Назва й примітка",
      "Дані трекера",
      "Заміна трекера",
    ]);
    expect(labels(more)).toEqual(["Видалити"]);
  });

  it("offers nothing about a tracker to an object without one", () => {
    expect(labels(objectCardActions(ALL_RIGHTS, card({ device: null })).edits)).toEqual([
      "Статус",
      "Тариф",
      "Сервер",
      "Платник",
      "Назва й примітка",
    ]);
  });

  it("archives only a disconnected object, and restores an archived one", () => {
    expect(labels(objectCardActions(ALL_RIGHTS, card({ status: "disconnected" })).more)).toEqual([
      "Архівувати",
      "Видалити",
    ]);
    expect(labels(objectCardActions(ALL_RIGHTS, card({ isArchived: true, device: null })).more)).toEqual(["Відновити"]);
  });

  it("follows what the person may do now", () => {
    const rights = { ...ALL_RIGHTS, canChangeTerms: false, canReplaceDevice: false, canDelete: false };
    const { edits, more } = objectCardActions(rights, card({}));
    expect(labels(edits)).toEqual(["Статус", "Дані трекера"]);
    expect(more).toEqual([]);
  });
});
