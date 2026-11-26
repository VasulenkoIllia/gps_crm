import {
  SUBSCRIBER_TYPE_KEYS,
  type IdSeries,
  type IdSeriesCreate,
  type IdSeriesList,
  type IdSeriesUpdate,
  type SubscriberType,
} from "@gps_crm/shared";
import { actorIdOf, recordActivity, type ActivityContext } from "../../core/activity/activity.repository.js";
import { isUniqueViolation, type DbOrTx } from "../../core/db/client.js";
import type { AppDeps } from "../../core/deps.js";
import { AppError } from "../../core/errors.js";
import { assertVersion, changedFields, hasChanges, notFound, requireActive } from "../references/index.js";
import * as repo from "./id-series.repository.js";

const NAME_TAKEN = "Така серія вже є";
const IN_USE = "Серію з типами клієнтів видалити не можна: спершу приберіть з неї типи";
const PROGRAM_TEXT = "Оберіть активну програму";
const SERIES_FIELDS = ["name", "prefix", "rangeFrom", "rangeTo", "nextNumber"] as const;

// Each change is one package: the lock, the check of the whole set, the journal
function writeSeries<T>(deps: Pick<AppDeps, "db">, work: (tx: DbOrTx) => Promise<T>): Promise<T> {
  return deps.db
    .$transaction(async (tx) => {
      await repo.lockIdSeries(tx);
      return work(tx);
    })
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
      throw new AppError(409, "name_taken", NAME_TAKEN, { name: NAME_TAKEN });
    });
}

type SeriesRange = Pick<IdSeriesCreate, "prefix" | "rangeFrom" | "rangeTo">;

// The exclusion in the database has the last word, here it gets the words of the module doc. Numbers with other letters
// are other IDs, so only the same letters can overlap.
function assertNoOverlap(all: IdSeries[], input: SeriesRange, ownId: string | null): void {
  const other = all.find(
    (series) =>
      series.id !== ownId &&
      series.prefix === input.prefix &&
      series.rangeFrom <= input.rangeTo &&
      input.rangeFrom <= series.rangeTo,
  );
  if (!other) return;
  const message = `Діапазон перетинається із серією «${other.name}»`;
  throw new AppError(422, "series_overlap", message, { rangeFrom: message });
}

// A new program of a series is an active one; a series keeps its program when that is deactivated later
async function programNameFor(tx: DbOrTx, programId: string, before: IdSeries | null): Promise<string> {
  if (before?.programId === programId) return before.programName;
  return (await requireActive(tx, "programs", programId, "programId", PROGRAM_TEXT)).name;
}

export async function listIdSeries(deps: Pick<AppDeps, "db">): Promise<IdSeriesList> {
  return { items: await repo.listIdSeries(deps.db) };
}

export function createIdSeries(
  deps: Pick<AppDeps, "db">,
  context: ActivityContext,
  input: IdSeriesCreate,
): Promise<{ id: string }> {
  return writeSeries(deps, async (tx) => {
    const program = await programNameFor(tx, input.programId, null);
    assertNoOverlap(await repo.listIdSeries(tx), input, null);
    const id = await repo.createIdSeries(tx, input, actorIdOf(context));
    await repo.assignTypes(tx, { seriesId: id, programId: input.programId }, input.types);
    await recordActivity(tx, context, {
      action: "id_series.created",
      entityType: "id_series",
      entityId: id,
      details: {
        label: input.name,
        program,
        prefix: input.prefix,
        rangeFrom: input.rangeFrom,
        rangeTo: input.rangeTo,
        nextNumber: input.nextNumber,
        types: input.types.join(", "),
      },
    });
    return { id };
  });
}

// In the order of the type in the base, as the series reads them: an alphabet would put B2B before B2C and see a change
// in every save of a series with both
function inTypeOrder(types: readonly SubscriberType[]): SubscriberType[] {
  return [...types].sort((a, b) => SUBSCRIBER_TYPE_KEYS.indexOf(a) - SUBSCRIBER_TYPE_KEYS.indexOf(b));
}

function typeChanges(before: IdSeries, input: IdSeriesUpdate): Record<string, [unknown, unknown]> {
  const [was, after] = [inTypeOrder(before.types), inTypeOrder(input.types)];
  return was.join() === after.join() ? {} : { types: [was.join(", "), after.join(", ")] };
}

export async function updateIdSeries(
  deps: Pick<AppDeps, "db">,
  context: ActivityContext,
  id: string,
  input: IdSeriesUpdate,
): Promise<void> {
  await writeSeries(deps, async (tx) => {
    await repo.lockSeries(tx, id);
    const before = await repo.findIdSeries(tx, id);
    if (!before) throw notFound();
    assertVersion(before, input.version);
    const program = await programNameFor(tx, input.programId, before);
    assertNoOverlap(await repo.listIdSeries(tx), input, id);
    const changes = {
      ...changedFields(before, input, [...SERIES_FIELDS]),
      ...typeChanges(before, input),
      ...(input.programId === before.programId ? {} : { program: [before.programName, program] as [string, string] }),
    };
    if (!hasChanges(changes)) return;
    await repo.clearTypes(tx, id);
    await repo.updateIdSeries(tx, id, input, actorIdOf(context));
    await repo.assignTypes(tx, { seriesId: id, programId: input.programId }, input.types);
    await recordActivity(tx, context, {
      action: "id_series.updated",
      entityType: "id_series",
      entityId: id,
      details: { label: input.name },
      changes,
    });
  });
}

export async function deleteIdSeries(deps: Pick<AppDeps, "db">, context: ActivityContext, id: string): Promise<void> {
  await writeSeries(deps, async (tx) => {
    const series = await repo.findIdSeries(tx, id);
    if (!series) throw notFound();
    if (series.types.length > 0) throw new AppError(409, "series_in_use", IN_USE);
    await repo.deleteIdSeries(tx, id);
    await recordActivity(tx, context, {
      action: "id_series.deleted",
      entityType: "id_series",
      entityId: id,
      details: { label: series.name, rangeFrom: series.rangeFrom, rangeTo: series.rangeTo },
    });
  });
}
