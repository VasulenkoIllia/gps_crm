import {
  isViewableFile,
  OBJECT_FILE_TEXT,
  OBJECT_FILES_FULL_TEXT,
  OBJECT_FILES_MAX,
  OBJECT_FILES_TOTAL_MAX,
  OBJECT_FILES_TOTAL_TEXT,
  type ObjectFileList,
} from "@gps_crm/shared";
import type { RecordScope } from "../../core/access/access.js";
import { actorIdOf, recordActivity, type ActivityContext } from "../../core/activity/activity.repository.js";
import type { DbOrTx } from "../../core/db/client.js";
import type { AppDeps } from "../../core/deps.js";
import { AppError } from "../../core/errors.js";
import { nameForType } from "../../core/files/file-name.js";
import { detectFileType } from "../../core/files/file-type.js";
import {
  countOwnerFiles,
  createFileRecord,
  deleteOwnerFiles,
  findShownFile,
  listShownFiles,
  markFileRemoved,
  placeFile,
} from "../../core/files/files.repository.js";
import { detectSpreadsheetType } from "../../core/files/spreadsheet-type.js";
import type { FileUpload } from "../../core/http/file-upload.js";
import { notFound, recordArchived } from "../references/index.js";
import { lockLiveObject, objectEvent } from "./objects.helpers.js";
import { findObjectLabel } from "./objects.queries.js";

// objects.md П28: what the rows of `files` say about an object
const OBJECT_OWNER = "object";

type FileDeps = Pick<AppDeps, "db" | "files" | "logger">;
type FileDisposition = "inline" | "attachment";

export function objectFileRefused(): AppError {
  return new AppError(422, "file_refused", OBJECT_FILE_TEXT, { file: OBJECT_FILE_TEXT });
}

async function requireObject(db: DbOrTx, id: string, scope: RecordScope) {
  const object = await findObjectLabel(db, id, scope);
  if (!object) throw notFound();
  return object;
}

async function uploaderNames(db: DbOrTx, ids: (string | null)[]): Promise<Map<string, string>> {
  const known = [...new Set(ids.filter((id): id is string => id !== null))];
  if (known.length === 0) return new Map();
  const users = await db.user.findMany({ where: { id: { in: known } }, select: { id: true, fullName: true } });
  return new Map(users.map(({ id, fullName }) => [id, fullName]));
}

export async function listObjectFiles(
  deps: Pick<AppDeps, "db">,
  scope: RecordScope,
  id: string,
): Promise<ObjectFileList> {
  await requireObject(deps.db, id, scope);
  const rows = await listShownFiles(deps.db, OBJECT_OWNER, id, OBJECT_FILES_MAX);
  const names = await uploaderNames(
    deps.db,
    rows.map(({ uploadedBy }) => uploadedBy),
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.originalName,
      mime: row.mime,
      size: row.size,
      uploadedAt: row.createdAt.toISOString(),
      uploadedByName: row.uploadedBy ? (names.get(row.uploadedBy) ?? null) : null,
    })),
  };
}

// 20 on the card, and 100 ever with those taken off, which stay on the disk (owner, 26.11.2026)
async function refuseWhenFull(db: DbOrTx, id: string): Promise<void> {
  if ((await countOwnerFiles(db, OBJECT_OWNER, id, { withRemoved: false })) >= OBJECT_FILES_MAX) {
    throw new AppError(409, "files_full", OBJECT_FILES_FULL_TEXT, { file: OBJECT_FILES_FULL_TEXT });
  }
  if ((await countOwnerFiles(db, OBJECT_OWNER, id, { withRemoved: true })) >= OBJECT_FILES_TOTAL_MAX) {
    throw new AppError(409, "files_total_full", OBJECT_FILES_TOTAL_TEXT, { file: OBJECT_FILES_TOTAL_TEXT });
  }
}

// What can be checked without a lock goes first, so that a refused file mostly never reaches the disk. The limits are
// checked once more under the lock, which settles two uploads at once.
export async function uploadObjectFile(
  deps: FileDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  upload: FileUpload,
): Promise<void> {
  const type = detectFileType(upload.content) ?? detectSpreadsheetType(upload.content);
  if (!type) throw objectFileRefused();
  const seen = await requireObject(deps.db, id, scope);
  if (seen.isArchived) throw recordArchived();
  await refuseWhenFull(deps.db, id);
  const originalName = nameForType(upload.fileName, type.mime);
  const file = { ownerType: OBJECT_OWNER, ownerId: id, originalName, mime: type.mime };
  const placed = await placeFile(deps.files, { ...file, content: upload.content });
  try {
    await deps.db.$transaction(async (tx) => {
      const object = await lockLiveObject(tx, id, scope);
      await refuseWhenFull(tx, id);
      await createFileRecord(tx, deps.files, file, placed, actorIdOf(context));
      await recordActivity(
        tx,
        context,
        objectEvent("object.file_uploaded", object, { details: { fileName: originalName } }),
      );
    });
  } catch (error) {
    await deps.files.remove(placed.key).catch((removal: unknown) => {
      deps.logger.warn({ err: removal }, "could not remove a file left by a failed upload");
    });
    throw error;
  }
}

interface ObjectFileContent {
  name: string;
  mime: string;
  content: Buffer;
  disposition: FileDisposition;
}

// D92: a look at a file goes to the journal of actions. A table a browser cannot show is always a download.
export async function readObjectFile(
  deps: FileDeps,
  context: ActivityContext,
  scope: RecordScope,
  ids: { id: string; fileId: string },
  asked: FileDisposition,
): Promise<ObjectFileContent> {
  const object = await requireObject(deps.db, ids.id, scope);
  const file = await findShownFile(deps.db, OBJECT_OWNER, ids.id, ids.fileId);
  if (!file) throw notFound();
  const content = await deps.files.read(file.key);
  if (!content) {
    deps.logger.error({ fileId: file.id }, "a file on record is missing from the storage");
    throw new AppError(404, "file_missing", "Файл не знайдено у сховищі");
  }
  const disposition = isViewableFile(file.mime) ? asked : "attachment";
  const action = disposition === "inline" ? "object.file_viewed" : "object.file_downloaded";
  await recordActivity(deps.db, context, objectEvent(action, object, { details: { fileName: file.originalName } }));
  return { name: file.originalName, mime: file.mime, content, disposition };
}

// П28: off the card, not off the disk: the row keeps who took it off and when
export async function removeObjectFile(
  deps: Pick<AppDeps, "db">,
  context: ActivityContext,
  scope: RecordScope,
  ids: { id: string; fileId: string },
): Promise<void> {
  await deps.db.$transaction(async (tx) => {
    const object = await lockLiveObject(tx, ids.id, scope);
    // Under the lock of the object: a second press of the same button waits here and finds the file gone
    const file = await findShownFile(tx, OBJECT_OWNER, ids.id, ids.fileId);
    const owned = { ownerType: OBJECT_OWNER, ownerId: ids.id, id: ids.fileId };
    if (!file || !(await markFileRemoved(tx, owned, actorIdOf(context)))) throw notFound();
    const details = { fileName: file.originalName };
    await recordActivity(tx, context, objectEvent("object.file_removed", object, { details }));
  });
}

// П17: the files of an object made by mistake go with it, those taken off it too. Inside its transaction; the storage
// follows once it is committed (removeStoredFiles).
export function deleteObjectFiles(tx: DbOrTx, id: string): Promise<string[]> {
  return deleteOwnerFiles(tx, OBJECT_OWNER, id);
}

// A file left on the disk costs a little space and no lie: the rows are already gone
export async function removeStoredFiles(deps: Pick<AppDeps, "files" | "logger">, keys: string[]): Promise<void> {
  for (const key of keys) {
    await deps.files.remove(key).catch((error: unknown) => {
      deps.logger.warn({ err: error }, "could not remove a file of a deleted object");
    });
  }
}
