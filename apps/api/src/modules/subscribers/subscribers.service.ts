import {
  dateText,
  correctableVersion,
  firstPayerOf,
  planReturn,
  planStart,
  planVersion,
  seriesCode,
  todayKyiv,
  valueSince,
  type CreatedSubscriber,
  type IdSeries,
  type SubscriberCodeInput,
  type StartPlan,
  type SubscriberCreate,
  type SubscriberTariffDateInput,
  type SubscriberTariffInput,
  type SubscriberUpdate,
} from "@gps_crm/shared";
import type { RecordScope } from "../../core/access/access.js";
import {
  actorIdOf,
  recordActivities,
  recordActivity,
  type ActivityContext,
} from "../../core/activity/activity.repository.js";
import type { AppConfig } from "../../core/config.js";
import { isUniqueViolation, type DbOrTx } from "../../core/db/client.js";
import type { AppDeps } from "../../core/deps.js";
import { AppError } from "../../core/errors.js";
import { assertVersion, changedFields, hasChanges, selectTariff, type SelectedTariff } from "../references/index.js";
import type { ClientObjects } from "./client-objects.js";
import * as contacts from "./contacts.repository.js";
import * as series from "./id-series.repository.js";
import * as payers from "./payers.repository.js";
import { requireLiveSubscriber } from "./subscribers.helpers.js";
import { findManagerName } from "./subscribers.queries.js";
import * as repo from "./subscribers.repository.js";

// П8
const CODE_ATTEMPTS = 20;
// Fifty people in one series queue on its row: each waits its turn instead of failing on the pool's short default
const CREATE_TRANSACTION = { maxWait: 10_000, timeout: 10_000 };
const MANAGER_TEXT = "Оберіть менеджера";
const UPDATED_FIELDS = ["type", "name", "taxId", "crmUrl", "graceDays", "discountKop", "note"] as const;
const NO_SERIES_TEXT = "Для цієї програми й типу немає серії ID: вкажіть ID або призначте серію на екрані «Серії ID»";

type SubscriberDeps = Pick<AppDeps, "db" | "config">;

// By the parts of the address: a text prefix takes https://crm.company.test@other.example for the CRM
function leadsTo(url: string, crmUrl: string): boolean {
  const target = URL.parse(url);
  const crm = new URL(crmUrl);
  return target?.origin === crm.origin && target.pathname.startsWith(crm.pathname);
}

// П13: a link is not required (К10 of D93), but one that is there leads to the CRM
function assertCrmAddress(config: AppConfig, url: string | null | undefined): void {
  if (!url || !config.crmUrl || leadsTo(url, config.crmUrl)) return;
  const message = `Посилання має вести на ${config.crmUrl}`;
  throw new AppError(422, "crm_url_foreign", message, { crmUrl: message });
}

async function requireManager(tx: DbOrTx, id: string): Promise<string> {
  const name = await findManagerName(tx, id);
  if (name === null) throw new AppError(422, "manager_unavailable", MANAGER_TEXT, { managerId: MANAGER_TEXT });
  return name;
}

// A name only for a client this person may see: the level `own` must not read the base through a check
function nameFor(scope: RecordScope, holder: { name: string } | null): string | null {
  return scope.managerId ? null : (holder?.name ?? null);
}

function codeTaken(holderName: string | null): AppError {
  const message = holderName ? `ID уже використовує клієнт «${holderName}»` : "ID уже використовує інший клієнт";
  return new AppError(409, "code_taken", message, { code: message });
}

function seriesProblem(message: string): AppError {
  return new AppError(409, "series_unavailable", message);
}

// Under the row lock of the series. A skipped number stays behind for good: only a person sets the counter back.
async function issueCode(tx: DbOrTx, idSeries: IdSeries, input: repo.NewSubscriber): Promise<CreatedSubscriber> {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const number = idSeries.nextNumber + attempt;
    if (number > idSeries.rangeTo) {
      throw seriesProblem(`Серія «${idSeries.name}» вичерпана. Розширте її на екрані «Серії ID»`);
    }
    const code = seriesCode(idSeries.prefix, number);
    const id = await repo.insertSubscriber(tx, input, code);
    if (id) {
      await series.advanceSeries(tx, idSeries.id, number + 1);
      return { id, code };
    }
  }
  throw seriesProblem(`У серії «${idSeries.name}» ${CODE_ATTEMPTS} номерів підряд зайняті. Змініть наступний номер`);
}

// К10 of D93: the ID a person typed in the form, wherever it falls; the counter of a series stays where it was
async function insertTypedCode(
  tx: DbOrTx,
  scope: RecordScope,
  code: string,
  input: repo.NewSubscriber,
): Promise<CreatedSubscriber> {
  const id = await repo.insertSubscriber(tx, input, code);
  if (!id) throw codeTaken(nameFor(scope, await repo.findCodeHolder(tx, code)));
  return { id, code };
}

// The series of the program and the type, locked, or what the journal says of an ID typed by hand
async function createdWithCode(
  tx: DbOrTx,
  scope: RecordScope,
  input: SubscriberCreate,
  subscriber: repo.NewSubscriber,
): Promise<{ created: CreatedSubscriber; seriesName: string | null }> {
  if (input.code) return { created: await insertTypedCode(tx, scope, input.code, subscriber), seriesName: null };
  const idSeries = await series.lockSeriesOf(tx, input.programId, input.type);
  if (!idSeries) throw new AppError(422, "series_missing", NO_SERIES_TEXT, { code: NO_SERIES_TEXT });
  return { created: await issueCode(tx, idSeries, subscriber), seriesName: idSeries.name };
}

interface CreatedParts {
  subscriber: CreatedSubscriber;
  contactId: string;
  payerId: string;
  seriesName: string | null;
  tariff: SelectedTariff;
  managerName: string;
}

function recordCreated(tx: DbOrTx, context: ActivityContext, input: SubscriberCreate, parts: CreatedParts) {
  const { subscriber, contactId, payerId, seriesName, tariff, managerName } = parts;
  const shared = { subscriberId: subscriber.id };
  return recordActivities(tx, context, [
    {
      ...shared,
      action: "subscriber.created",
      entityType: "subscriber",
      entityId: subscriber.id,
      details: {
        label: input.name,
        code: subscriber.code,
        ...(seriesName ? { series: seriesName } : {}),
        manager: managerName,
        tariff: tariff.name,
        validFrom: input.tariffValidFrom,
      },
    },
    {
      ...shared,
      action: "contact.created",
      entityType: "contact",
      entityId: contactId,
      details: { label: input.contact.fullName },
    },
    {
      ...shared,
      action: "payer.created",
      entityType: "payer",
      entityId: payerId,
      details: { label: input.name, paymentMethod: input.payer.paymentMethod },
    },
  ]);
}

async function createFirstContact(tx: DbOrTx, id: string, input: SubscriberCreate, createdBy: string | null) {
  return contacts.createContact(
    tx,
    id,
    {
      ...input.contact,
      // The person's own page in the CRM, or the client's one, as the first person had it before К10 of D93
      crmUrl: input.contact.crmUrl ?? input.crmUrl ?? null,
      isPrimary: true,
      billingNotify: true,
      techNotify: true,
      isActive: true,
    },
    createdBy,
  );
}

// payers.md П2: the most frequent case, the client pays for itself
async function createFirstPayer(tx: DbOrTx, id: string, input: SubscriberCreate, createdBy: string | null) {
  const payerId = await payers.createPayer(tx, firstPayerOf(input), createdBy);
  await payers.linkPayer(tx, payerId, id, createdBy);
  return payerId;
}

function newSubscriberOf(input: SubscriberCreate, managerId: string, createdBy: string | null): repo.NewSubscriber {
  const { type, name, crmUrl, graceDays, discountKop, note, programId, tariffId } = input;
  return {
    type,
    name,
    taxId: input.taxId ?? null,
    crmUrl: crmUrl ?? null,
    managerId,
    graceDays,
    discountKop,
    note,
    programId,
    tariffId,
    tariffFrom: input.tariffValidFrom,
    createdBy,
  };
}

export function createSubscriber(
  deps: SubscriberDeps,
  context: ActivityContext,
  scope: RecordScope,
  input: SubscriberCreate,
): Promise<CreatedSubscriber> {
  assertCrmAddress(deps.config, input.crmUrl);
  const actorId = actorIdOf(context);
  const managerId = scope.managerId ?? input.managerId ?? actorId;
  if (!managerId) throw new AppError(422, "manager_unavailable", MANAGER_TEXT, { managerId: MANAGER_TEXT });
  return deps.db.$transaction(async (tx) => {
    // The tariff before the series, always: two creations then never hold them the other way round
    const tariff = await selectTariff(tx, input.programId, input.tariffId);
    const managerName = await requireManager(tx, managerId);
    const { created: subscriber, seriesName } = await createdWithCode(
      tx,
      scope,
      input,
      newSubscriberOf(input, managerId, actorId),
    );
    await repo.openTariffPeriod(tx, subscriber.id, tariff.id, input.tariffValidFrom, actorId);
    const contactId = await createFirstContact(tx, subscriber.id, input, actorId);
    const payerId = await createFirstPayer(tx, subscriber.id, input, actorId);
    const parts = { subscriber, contactId, payerId, seriesName, tariff, managerName };
    await recordCreated(tx, context, input, parts);
    return subscriber;
  }, CREATE_TRANSACTION);
}

export async function updateSubscriber(
  deps: SubscriberDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  input: SubscriberUpdate,
): Promise<void> {
  assertCrmAddress(deps.config, input.crmUrl);
  await deps.db.$transaction(async (tx) => {
    const before = await requireLiveSubscriber(tx, id, scope);
    assertVersion(before, input.version);
    const isNewManager = before.managerId !== input.managerId;
    const manager = isNewManager ? await requireManager(tx, input.managerId) : before.managerName;
    const changes = {
      ...changedFields(before, input, [...UPDATED_FIELDS]),
      ...(isNewManager ? { manager: [before.managerName, manager] as [string, string] } : {}),
    };
    if (!hasChanges(changes)) return;
    await repo.updateSubscriber(tx, id, input, actorIdOf(context));
    await recordActivity(tx, context, {
      action: "subscriber.updated",
      entityType: "subscriber",
      entityId: id,
      subscriberId: id,
      details: { label: input.name },
      changes,
    });
  });
}

export async function changeSubscriberCode(
  deps: SubscriberDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  input: SubscriberCodeInput,
): Promise<void> {
  await deps.db
    .$transaction(async (tx) => {
      const before = await requireLiveSubscriber(tx, id, scope);
      assertVersion(before, input.version);
      if (before.code === input.code) return;
      await repo.updateCode(tx, id, input.code, actorIdOf(context));
      await recordActivity(tx, context, {
        action: "subscriber.code_changed",
        entityType: "subscriber",
        entityId: id,
        subscriberId: id,
        details: { label: before.name },
        changes: { code: [before.code, input.code] },
      });
    })
    .catch(async (error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
      throw codeTaken(nameFor(scope, await repo.findCodeHolder(deps.db, input.code)));
    });
}

// П25, П27. A past version stays as it was. A new one replaces the one of the same date and every one that has not begun
// (one change is planned at a time, К7 of D93); those close on their own start: an empty period that overlaps nothing.
async function rewritePeriods(tx: DbOrTx, periods: repo.TariffPeriod[], validFrom: string, today: string) {
  const { blockedBy, closings } = planVersion(periods, validFrom, today);
  if (blockedBy) {
    const message = `Вже є версія тарифу від ${dateText(blockedBy.validFrom)}: вкажіть цю дату або пізнішу`;
    throw new AppError(409, "tariff_date_overlap", message, { validFrom: message });
  }
  for (const { id, validTo } of closings) await repo.closeTariffPeriod(tx, id, validTo);
}

// D97: back to the tariff of the version in force, a change cancels the planned one and opens no version that repeats
// it. False when there was nothing to write: that tariff holds with nothing planned.
async function writeClientTariff(
  tx: DbOrTx,
  subscriberId: string,
  version: { tariffId: string; validFrom: string; today: string; actorId: string | null },
): Promise<boolean> {
  const { tariffId, validFrom, today, actorId } = version;
  const periods = await repo.findTariffPeriods(tx, subscriberId);
  const back = planReturn(periods, validFrom, today, (period) => period.tariffId === tariffId);
  if (!back) {
    await rewritePeriods(tx, periods, validFrom, today);
    await repo.openTariffPeriod(tx, subscriberId, tariffId, validFrom, actorId);
    return true;
  }
  for (const { id, validTo } of back.cancelled) await repo.closeTariffPeriod(tx, id, validTo);
  if (back.reopened) await repo.reopenTariffPeriod(tx, back.reopened);
  return back.cancelled.length > 0 || back.reopened !== null;
}

// D91: a version of the same tariff, say from a later date, leaves the day it took over where it was
async function tariffSince(tx: DbOrTx, subscriberId: string, validFrom: string): Promise<string> {
  const periods = await repo.findTariffPeriods(tx, subscriberId);
  return valueSince(periods, (one, other) => one.tariffId === other.tariffId) ?? validFrom;
}

export async function changeSubscriberTariff(
  deps: SubscriberDeps & { objects: ClientObjects },
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  input: SubscriberTariffInput,
): Promise<void> {
  const today = todayKyiv();
  await deps.db.$transaction(async (tx) => {
    const before = await requireLiveSubscriber(tx, id, scope);
    const tariff = await selectTariff(tx, input.programId, input.tariffId);
    const actorId = actorIdOf(context);
    const version = { tariffId: tariff.id, validFrom: input.validFrom, today, actorId };
    if (!(await writeClientTariff(tx, id, version))) return;
    const tariffFrom = await tariffSince(tx, id, input.validFrom);
    await repo.mirrorTariff(tx, id, { programId: tariff.programId, tariffId: tariff.id, tariffFrom }, actorId);
    const objectsServer = await deps.objects.followClientTariff(tx, context, id, tariff, input.serverId);
    await recordActivity(tx, context, {
      action: "subscriber.tariff_changed",
      entityType: "subscriber",
      entityId: id,
      subscriberId: id,
      details: { label: before.name, validFrom: input.validFrom, ...(objectsServer ? { objectsServer } : {}) },
      changes: { tariff: [before.tariffName, tariff.name] },
    });
  });
}

function dateOutside({ side, date }: NonNullable<StartPlan["limit"]>): AppError {
  const message =
    side === "after"
      ? `Вкажіть дату пізніше за ${dateText(date)}: з цього дня діє попередня версія тарифу`
      : `Вкажіть дату раніше за ${dateText(date)}: з цього дня ця версія тарифу вже не діє`;
  return new AppError(409, "tariff_date_outside", message, { validFrom: message });
}

// К12 of D94 (П34): the start of the version under «Діє з» of the card, corrected in place, and the version before it
// follows. One that has ended, or a tab left open past the day the planned one began, is refused as changed. The newest
// version stays the newest, so the mirrors keep their tariff and only the day it took over may move (D91).
export async function changeSubscriberTariffDate(
  deps: SubscriberDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  input: SubscriberTariffDateInput,
): Promise<void> {
  await deps.db.$transaction(async (tx) => {
    const before = await requireLiveSubscriber(tx, id, scope);
    const periods = await repo.findTariffPeriods(tx, id);
    const target = correctableVersion(periods, todayKyiv());
    if (target?.id !== input.periodId)
      throw new AppError(409, "tariff_version_changed", "Тариф клієнта вже змінили. Закрийте вікно й відкрийте знову");
    if (target.validFrom === input.validFrom) return;
    const { limit, writes } = planStart(periods, target, input.validFrom);
    if (limit) throw dateOutside(limit);
    const actorId = actorIdOf(context);
    await repo.moveTariffPeriods(tx, writes);
    const tariffFrom = await tariffSince(tx, id, input.validFrom);
    await repo.mirrorTariff(tx, id, { programId: before.programId, tariffId: before.tariffId, tariffFrom }, actorId);
    await recordActivity(tx, context, {
      action: "subscriber.tariff_date_changed",
      entityType: "subscriber",
      entityId: id,
      subscriberId: id,
      details: { label: before.name },
      changes: { validFrom: [target.validFrom, input.validFrom] },
    });
  });
}
