import {
  CLIENT_OBJECTS_FROM,
  dateText,
  type ClientObjectsStatus,
  type ClientObjectsStatusChange,
  type ClientObjectsStatusResult,
} from "@gps_crm/shared";
import type { RecordScope } from "../../core/access/access.js";
import { actorIdOf, recordActivities, type ActivityContext } from "../../core/activity/activity.repository.js";
import type { AppDeps } from "../../core/deps.js";
import { AppError } from "../../core/errors.js";
import { refreshRollup, requireLiveSubscriber } from "../subscribers/index.js";
import { dateRefused } from "./objects.actions.service.js";
import { objectEvent } from "./objects.helpers.js";
import * as repo from "./objects.repository.js";

type ObjectDeps = Pick<AppDeps, "db">;

// The biggest client of the seed of 1M, 2008 objects, takes 1.5 s in the database on a cold cache and 0.3 s warm: room
// over the default 5 s of Prisma, as the creation of an object has
const BULK_TRANSACTION = { maxWait: 10_000, timeout: 10_000 };

const NONE_TEXT: Record<ClientObjectsStatus, string> = {
  suspended: "У клієнта немає активних об'єктів",
  active: "У клієнта немає призупинених об'єктів",
};

// П9 for each of them, as in assertTransition: a day before the period an object stands in now would overlap it. The latest
// one is named, so the date that fits them all is in the text.
function assertDate(objects: repo.StatusObject[], validFrom: string): void {
  const latest = objects.reduce((last, object) => (object.statusFrom > last.statusFrom ? object : last));
  if (validFrom >= latest.statusFrom) return;
  const since = dateText(latest.statusFrom);
  const message = `Об'єкт «${latest.name}» має поточний статус з ${since}: вкажіть цю дату або пізнішу`;
  throw dateRefused("status_date_overlap", "validFrom", message);
}

// К11 (D93, objects.md П27): all of them in one transaction, so a client never stays half on pause. The status of the
// client follows from its objects (subscribers.md П17).
export async function changeClientObjectsStatus(
  deps: ObjectDeps,
  context: ActivityContext,
  scope: RecordScope,
  input: ClientObjectsStatusChange,
): Promise<ClientObjectsStatusResult> {
  const actorId = actorIdOf(context);
  const from = CLIENT_OBJECTS_FROM[input.status];
  return deps.db.$transaction(async (tx) => {
    await requireLiveSubscriber(tx, input.subscriberId, scope);
    const objects = await repo.lockClientObjectsIn(tx, input.subscriberId, from);
    if (objects.length === 0) throw new AppError(409, "no_objects", NONE_TEXT[input.status]);
    assertDate(objects, input.validFrom);
    const ids = objects.map((object) => object.id);
    const { status, validFrom, note } = input;
    const period = { status, validFrom, reasonId: null, note, createdBy: actorId };
    await repo.closeStatusPeriods(tx, ids, validFrom);
    await repo.openStatusPeriods(tx, ids, period);
    await repo.mirrorStatus(tx, ids, period, actorId);
    await refreshRollup(tx, input.subscriberId);
    const changes = { status: [from, status] as [string, string] };
    await recordActivities(
      tx,
      context,
      objects.map((object) => objectEvent("object.status_changed", object, { details: { validFrom }, changes })),
    );
    return { changed: objects.length };
  }, BULK_TRANSACTION);
}
