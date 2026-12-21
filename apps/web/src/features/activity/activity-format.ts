import {
  activityEntityLabel,
  activityFieldLabel,
  BILLING_MODELS,
  DEVICE_OWNERSHIPS,
  DEVICE_STATUS_META,
  formatMoney,
  OBJECT_STATUS_META,
  PAYMENT_METHODS,
  SIM_STATUS_META,
  USER_STATUS_META,
  type ActivityEvent,
  type StatusMeta,
} from "@gps_crm/shared";
import { formatDate, isDateValue } from "../../lib/dayjs";
import { EMPTY_VALUE } from "../../lib/format";

type Labels = Partial<Record<string, string>>;

const LABELS_BY_FIELD: Partial<Record<string, Labels>> = {
  billingModel: BILLING_MODELS,
  paymentMethod: PAYMENT_METHODS,
  ownership: DEVICE_OWNERSHIPS,
};

// A state is a word of its own record: "active" is «Активний» for an object and «У трекері» for a SIM
const STATUS_BY_ENTITY: Partial<Record<string, Partial<Record<string, StatusMeta>>>> = {
  object: OBJECT_STATUS_META,
  user: USER_STATUS_META,
  device: DEVICE_STATUS_META,
  sim: SIM_STATUS_META,
};

const TEXT_BY_FIELD: Partial<Record<string, (value: string) => string>> = {
  kind: activityEntityLabel,
};

// The journal keeps a business date as YYYY-MM-DD, and the screen shows every date as ДД.ММ.РРРР (05-ui-standard.md)
const DATE_FIELDS = new Set([
  "validFrom",
  "validTo",
  "validUntil",
  "signedOn",
  "terminatedOn",
  "installedOn",
  "removedOn",
  "connectedOn",
  "statusFrom",
]);

const MONEY_FIELD = /Kop$/;

function textOf(value: string, field: string, entityType: string | null): string {
  if (field === "status") return STATUS_BY_ENTITY[entityType ?? ""]?.[value]?.label ?? value;
  if (DATE_FIELDS.has(field)) return isDateValue(value) ? formatDate(value) : value;
  return LABELS_BY_FIELD[field]?.[value] ?? TEXT_BY_FIELD[field]?.(value) ?? value;
}

// The journal keeps values as they are stored, and only the screen knows that 16000 in a price means 160,00 грн
export function formatActivityValue(value: unknown, field = "", entityType: string | null = null): string {
  if (value === null || value === undefined || value === "") return EMPTY_VALUE;
  if (typeof value === "boolean") return value ? "Так" : "Ні";
  if (typeof value === "number" && MONEY_FIELD.test(field)) return formatMoney(value);
  if (typeof value === "string") return textOf(value, field, entityType);
  return JSON.stringify(value);
}

export function entityText(event: Pick<ActivityEvent, "entityType" | "entityLabel">): string {
  if (!event.entityType) return EMPTY_VALUE;
  const kind = activityEntityLabel(event.entityType);
  return event.entityLabel ? `${kind}: ${event.entityLabel}` : kind;
}

export function changeSummary(event: Pick<ActivityEvent, "changes">): string {
  return event.changes.map(({ field }) => activityFieldLabel(field)).join(", ") || EMPTY_VALUE;
}
