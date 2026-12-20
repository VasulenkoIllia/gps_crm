import { z } from "zod";

const ACTIVITY_PAGE_DEFAULT = 50;
const ACTIVITY_PAGE_MAX = 100;
const ARCHIVE_PAGE_DEFAULT = 50;
const ARCHIVE_PAGE_MAX = 100;
const ID_LENGTH_MAX = 100;

// Every action of the journal with its label: the screen's filter and the rows read from here (activity.md П2)
export const ACTIVITY_ACTIONS = {
  "auth.login": "Вхід",
  "auth.login_failed": "Невдала спроба входу",
  "auth.logout": "Вихід",
  "auth.logout_everywhere": "Вихід на всіх пристроях",
  "auth.session_ended": "Сесію завершено",
  "auth.password_changed": "Зміна пароля",
  "auth.password_reset": "Скидання пароля",
  "auth.password_reset_requested": "Запит на скидання пароля",
  "auth.password_reset_link_created": "Посилання для скидання пароля",
  "two_factor.enabled": "Увімкнення 2FA",
  "two_factor.reset": "Скидання 2FA",
  "two_factor.recovery_code_used": "Вхід кодом відновлення",
  "two_factor.recovery_codes_regenerated": "Нові коди відновлення",
  "user.first_admin_created": "Перший адміністратор",
  "user.invited": "Запрошення",
  "user.invitation_accepted": "Запрошення прийнято",
  "user.profile_updated": "Зміна профілю",
  "user.blocked": "Блокування",
  "user.unblocked": "Розблокування",
  "record.archived": "Архівування",
  "record.restored": "Відновлення з архіву",
  "reference.created": "Новий запис довідника",
  "reference.updated": "Зміна запису довідника",
  "reference.deactivated": "Деактивація запису довідника",
  "reference.restored": "Відновлення запису довідника",
  "reference.tariff_version_created": "Нова версія тарифу",
  "reference.price_added": "Нова ціна послуги",
  "reference.price_cancelled": "Видалення запланованої ціни послуги",
  "reference.cost_added": "Нова собівартість",
  "reference.cost_cancelled": "Видалення запланованої собівартості",
  "subscriber.created": "Новий клієнт",
  "subscriber.updated": "Зміна клієнта",
  "subscriber.code_changed": "Зміна ID клієнта",
  "subscriber.tariff_changed": "Зміна тарифу клієнта",
  "subscriber.tariff_date_changed": "Зміна дати тарифу клієнта",
  "subscriber.archived": "Архівування клієнта",
  "subscriber.restored": "Відновлення клієнта",
  "subscriber.deleted": "Видалення клієнта",
  "id_series.created": "Нова серія ID",
  "id_series.updated": "Зміна серії ID",
  "id_series.deleted": "Видалення серії ID",
  "contact.created": "Новий контакт",
  "contact.updated": "Зміна контакту",
  "contact.primary_changed": "Новий основний контакт",
  "contact.archived": "Архівування контакту",
  "contact.restored": "Відновлення контакту",
  "contact.deleted": "Видалення контакту",
  "payer.created": "Новий платник",
  "payer.updated": "Зміна платника",
  "payer.linked": "Прив'язка платника",
  "payer.unlinked": "Відв'язка платника",
  "payer.archived": "Архівування платника",
  "payer.restored": "Відновлення платника",
  "contract.created": "Новий договір",
  "contract.updated": "Зміна договору",
  "contract.archived": "Архівування договору",
  "contract.restored": "Відновлення договору",
  "contract.file_uploaded": "Завантаження файлу договору",
  "contract.file_viewed": "Перегляд файлу договору",
  "contract.file_downloaded": "Скачування файлу договору",
  "device.created": "Новий трекер",
  "device.updated": "Зміна трекера",
  "device.state_changed": "Зміна стану трекера",
  "device.archived": "Архівування трекера",
  "device.restored": "Відновлення трекера",
  "device.deleted": "Видалення трекера",
  "device.installed": "Встановлення трекера",
  "device.replaced": "Заміна трекера",
  "sim.created": "Нова SIM",
  "sim.updated": "Зміна SIM",
  "sim.state_changed": "Зміна стану SIM",
  "sim.archived": "Архівування SIM",
  "sim.restored": "Відновлення SIM",
  "sim.deleted": "Видалення SIM",
  "sim.installed": "Встановлення SIM",
  "sim.replaced": "Заміна SIM",
  "sensor.created": "Новий датчик",
  "sensor.updated": "Зміна датчика",
  "sensor.archived": "Архівування датчика",
  "sensor.restored": "Відновлення датчика",
  "sensor.deleted": "Видалення датчика",
  "sensor.installed": "Встановлення датчика",
  "sensor.removed": "Зняття датчика",
  "object.created": "Новий об'єкт",
  "object.updated": "Зміна об'єкта",
  "object.status_changed": "Зміна статусу об'єкта",
  "object.terms_changed": "Зміна умов об'єкта",
  "object.addons_changed": "Зміна послуг об'єкта",
  "object.archived": "Архівування об'єкта",
  "object.restored": "Відновлення об'єкта",
  "object.deleted": "Видалення об'єкта",
  "object.file_uploaded": "Завантаження файлу об'єкта",
  "object.file_removed": "Файл об'єкта прибрано",
  "object.file_viewed": "Перегляд файлу об'єкта",
  "object.file_downloaded": "Скачування файлу об'єкта",
  "export.completed": "Експорт в Excel",
  "export.downloaded": "Скачування експорту",
  "job.run_requested": "Ручний запуск задачі",
  "system.deployed": "Нова версія",
} as const;

export type ActivityAction = keyof typeof ACTIVITY_ACTIONS;

const ACTIVITY_ACTION_KEYS = Object.keys(ACTIVITY_ACTIONS) as ActivityAction[];

// D92: one line of the package stands for what went to the archive or came back with it. Each record still writes its
// own line in the same request (activity.md §11), and a journal with no filter by action or record shows the package
// alone, which opens to them.
export const PACKAGE_ACTIONS = ["record.archived", "record.restored"] as const satisfies ActivityAction[];
export type PackageAction = (typeof PACKAGE_ACTIONS)[number];

export const PACKAGE_ITEM_ACTIONS = [
  "subscriber.archived",
  "subscriber.restored",
  "contact.archived",
  "contact.restored",
  "payer.archived",
  "payer.restored",
  "contract.archived",
  "contract.restored",
  "object.archived",
  "object.restored",
  "device.archived",
  "device.restored",
  "sim.archived",
  "sim.restored",
  "sensor.archived",
  "sensor.restored",
  "reference.deactivated",
  "reference.restored",
] as const satisfies ActivityAction[];

// D92: a look at a file changes nothing, so only the journal of actions shows it, not a card
export const FILE_READ_ACTIONS = [
  "contract.file_viewed",
  "contract.file_downloaded",
  "object.file_viewed",
  "object.file_downloaded",
  "export.downloaded",
] as const satisfies ActivityAction[];

export function isPackageEvent(event: { action: string; entityId: string | null }): boolean {
  return (PACKAGE_ACTIONS as readonly string[]).includes(event.action) && event.entityId !== null;
}

export const ACTIVITY_ENTITY_TYPES = {
  user: "Користувач",
  job: "Фонова задача",
  archive_batch: "Пакет архіву",
  program: "Програма",
  monitoring_server: "Сервер",
  tariff: "Тариф",
  addon: "Послуга",
  tracker_model: "Модель трекера",
  sim_operator: "Оператор SIM",
  sim_plan: "Тариф оператора SIM",
  contractor: "Підрядник",
  disconnect_reason: "Причина відключення",
  subscriber: "Клієнт",
  id_series: "Серія ID",
  contact: "Контакт",
  payer: "Платник",
  contract: "Договір",
  object: "Об'єкт",
  device: "Трекер",
  sim: "SIM-картка",
  sensor: "Датчик",
  export: "Експорт",
} as const;

export type ActivityEntityType = keyof typeof ACTIVITY_ENTITY_TYPES;

const ACTIVITY_ENTITY_TYPE_KEYS = Object.keys(ACTIVITY_ENTITY_TYPES) as ActivityEntityType[];

export const activityEntityIdSchema = z.uuid("Це не схоже на ідентифікатор запису");

// Field names of the journal in the people's words; a name left out here shows as it is
export const ACTIVITY_FIELD_LABELS: Record<string, string> = {
  fullName: "ПІБ",
  status: "Статус",
  roleKey: "Роль",
  email: "Email",
  reason: "Причина",
  repeated: "Повторно",
  isKnown: "Адреса є в системі",
  codesLeft: "Лишилось кодів",
  version: "Версія",
  previousVersion: "Попередня версія",
  itemCount: "Кількість записів",
  kind: "Вид записів",
  job: "Задача",
  name: "Назва",
  note: "Примітка",
  sortOrder: "Порядок у списку",
  url: "Адреса",
  program: "Програма",
  programs: "Програми",
  server: "Сервер",
  // D96, Д6: the server the objects on the client's tariff went to with a tariff of another program
  objectsServer: "Сервер об'єктів",
  operator: "Оператор",
  billingModel: "Період",
  priceKop: "Ціна",
  costKop: "Собівартість",
  validFrom: "Діє з",
  basedOn: "На основі тарифу",
  code: "ID",
  series: "Серія",
  prefix: "Літери ID",
  // К6 of D93 took the field away; the changes of it written before still read in the journal
  legacyCode: "Старий номер",
  type: "Тип",
  taxId: "ЄДРПОУ / ІПН",
  crmUrl: "Посилання на CRM",
  manager: "Менеджер",
  graceDays: "Відстрочка, днів",
  discountKop: "Знижка",
  tariff: "Тариф",
  position: "Посада",
  phone: "Телефон",
  phone2: "Додатковий телефон",
  // Before 26.11.2026 a contact had one channel (D93, К10); the changes of it written then still read in the journal
  channel: "Канал повідомлень",
  channels: "Канали повідомлень",
  telegramChatId: "Telegram Chat ID",
  viberChatId: "Viber Chat ID",
  isPrimary: "Основна особа",
  billingNotify: "Повідомлення про оплату",
  techNotify: "Технічні повідомлення",
  isActive: "Активна",
  paymentMethod: "Форма оплати",
  legalName: "Повна назва юрособи",
  vchasnoEmail: "Пошта для «Вчасно»",
  detailsContact: "Контакт для реквізитів",
  paymentTermsNote: "Умови оплати",
  payer: "Платник",
  number: "Номер договору",
  signedOn: "Дата підписання",
  validUntil: "Діє до",
  terminatedOn: "Дата розірвання",
  fileName: "Файл",
  rangeFrom: "Діапазон від",
  rangeTo: "Діапазон до",
  nextNumber: "Наступний номер",
  types: "Типи клієнтів",
  imei: "IMEI",
  model: "Модель трекера",
  ownership: "Власність",
  iccid: "ICCID або SN",
  msisdn: "Номер SIM",
  // О6 of D96: a SIM of the client's own stands on the object with its number at most
  clientSim: "SIM клієнта",
  clientSimMsisdn: "Номер SIM клієнта",
  plan: "Тариф оператора",
  serialNo: "Серійний номер",
  contractor: "Підрядник",
  installedOn: "Дата встановлення",
  removedOn: "Дата зняття",
  connectedOn: "Дата підключення",
  statusFrom: "Статус діє з",
  addon: "Послуга",
  validTo: "Діє до",
  oldTrackerState: "Стан старого трекера",
  subscriber: "Клієнт",
  list: "Список",
  rowCount: "Рядків",
  filters: "Фільтри",
};

// A detail that names the record: the journal shows it in the column «Запис» and not among the facts (activity.queries.ts)
export const ACTIVITY_ENTITY_LABEL_FIELD = "label";

// The moment to the microsecond, as text: a Date stops at milliseconds, and a page could then lose a row of the same one
const ACTIVITY_CURSOR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
// PostgreSQL has no year 0, and without this such a date would come back as a 500 instead of a refusal
const EARLIEST_MOMENT = "0001-01-01T00:00:00Z";

export interface ActivityCursor {
  occurredAt: string;
  id: string;
}

export function encodeActivityCursor(cursor: ActivityCursor): string {
  return `${cursor.occurredAt}_${cursor.id}`;
}

export function decodeActivityCursor(value: string): ActivityCursor {
  const [occurredAt = "", id = ""] = value.split("_");
  return { occurredAt, id };
}

const activityEventBaseSchema = z.strictObject({
  id: z.string(),
  occurredAt: z.string(),
  actorKind: z.enum(["user", "system"]),
  actorName: z.string().nullable(),
  action: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  entityLabel: z.string().nullable(),
  // { field: [before, after] } and plain facts, kept apart: П3 leaves no value of a secret in either
  changes: z.array(z.strictObject({ field: z.string(), before: z.unknown(), after: z.unknown() })),
  details: z.array(z.strictObject({ field: z.string(), value: z.unknown() })),
  ip: z.string().nullable(),
  requestId: z.string().nullable(),
});
export type ActivityEvent = z.infer<typeof activityEventBaseSchema>;

export const activityListSchema = z.strictObject({
  items: z.array(activityEventBaseSchema),
  nextCursor: z.string().nullable(),
});
export type ActivityList = z.infer<typeof activityListSchema>;

const isSinceEarliestMoment = (moment: string) => moment >= EARLIEST_MOMENT;

// Date.parse moves 30 February on to March, and the database then refuses what passed here
const activityCursorMomentSchema = z.iso.datetime({ precision: 6 }).refine(isSinceEarliestMoment);

const activityCursorSchema = z
  .string()
  .regex(ACTIVITY_CURSOR, "Некоректний курсор")
  .refine(
    (cursor) => activityCursorMomentSchema.safeParse(decodeActivityCursor(cursor).occurredAt).success,
    "Некоректний курсор",
  );

const activityMomentSchema = z.iso
  .datetime({ error: "Некоректна дата" })
  .refine(isSinceEarliestMoment, "Некоректна дата");

// Keys match the columns of the filter row: an unknown key is refused, like everywhere else
export const activityListQuerySchema = z
  .strictObject({
    cursor: activityCursorSchema.optional(),
    limit: z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_DEFAULT),
    from: activityMomentSchema.optional(),
    // Exclusive, so that consecutive periods meet without a gap
    to: activityMomentSchema.optional(),
    actorId: z.uuid("Некоректний ідентифікатор").optional(),
    action: z.enum(ACTIVITY_ACTION_KEYS as [ActivityAction, ...ActivityAction[]]).optional(),
    entityType: z.enum(ACTIVITY_ENTITY_TYPE_KEYS as [ActivityEntityType, ...ActivityEntityType[]]).optional(),
    entityId: activityEntityIdSchema.optional(),
    subscriberId: z.uuid("Некоректний ідентифікатор").optional(),
  })
  .refine((query) => !query.from || !query.to || query.from < query.to, {
    path: ["to"],
    message: "Кінець періоду раніше за початок",
  });
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

export const activityActorListSchema = z.strictObject({
  items: z.array(z.strictObject({ id: z.string(), fullName: z.string() })),
});
export type ActivityActorList = z.infer<typeof activityActorListSchema>;

export const archiveBatchSchema = z.strictObject({
  id: z.string(),
  entityType: z.string(),
  label: z.string(),
  itemCount: z.number(),
  archivedAt: z.string(),
  archivedByName: z.string().nullable(),
});
export type ArchiveBatch = z.infer<typeof archiveBatchSchema>;

export const archiveListSchema = z.strictObject({
  items: z.array(archiveBatchSchema),
  nextCursor: z.string().nullable(),
});
export type ArchiveList = z.infer<typeof archiveListSchema>;

export const archiveListQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(ARCHIVE_PAGE_MAX).default(ARCHIVE_PAGE_DEFAULT),
});
export type ArchiveListQuery = z.infer<typeof archiveListQuerySchema>;

export const archiveBatchParamsSchema = z.strictObject({
  batchId: z.uuid("Некоректний ідентифікатор").max(ID_LENGTH_MAX),
});

export const activityPackageQuerySchema = z.strictObject({
  action: z.enum(PACKAGE_ACTIONS),
});
export type ActivityPackageQuery = z.infer<typeof activityPackageQuerySchema>;

// The lines of one package, oldest first. A package past the cap says how many it holds in its own line (itemCount).
export const PACKAGE_ITEMS_MAX = 200;

export function activityActionLabel(action: string): string {
  return ACTIVITY_ACTIONS[action as ActivityAction] ?? action;
}

export function activityEntityLabel(entityType: string): string {
  return ACTIVITY_ENTITY_TYPES[entityType as ActivityEntityType] ?? entityType;
}

export function activityActorLabel(event: Pick<ActivityEvent, "actorKind" | "actorName">): string {
  return event.actorKind === "system" ? "Система" : (event.actorName ?? "-");
}

export function activityFieldLabel(field: string): string {
  return ACTIVITY_FIELD_LABELS[field] ?? field;
}
