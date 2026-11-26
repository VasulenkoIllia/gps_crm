import { createHash, randomUUID } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { DbOrTx } from "../db/client.js";
import type { FileStorage } from "./file-storage.js";

const KEY_PREFIX_LENGTH = 2;

export interface NewFile {
  ownerType: string;
  ownerId: string;
  originalName: string;
  mime: string;
  content: Buffer;
}

export interface PlacedFile {
  key: string;
  sha256: string;
  size: number;
}

export interface StoredFileRow {
  id: string;
  key: string;
  originalName: string;
  mime: string;
  size: number;
}

const FILE_ROW = { id: true, key: true, originalName: true, mime: true, size: true } as const;

function newKey(ownerType: string): string {
  const id = randomUUID();
  return `${ownerType}/${id.slice(0, KEY_PREFIX_LENGTH)}/${id}`;
}

// Outside the transaction, before it: a file left behind by a failed one costs a little disk, and the caller removes it.
// A row with no file behind it would be a lie the journal repeats.
export async function placeFile(storage: FileStorage, file: NewFile): Promise<PlacedFile> {
  const key = newKey(file.ownerType);
  await storage.put(key, file.content);
  return { key, sha256: createHash("sha256").update(file.content).digest("hex"), size: file.content.length };
}

// As placeFile, for content still being written: the key comes back at once, so the caller can remove what part of
// the file is there when the writing fails. Destroying the content with an error ends the writing; a failure of the
// storage destroys the content in turn.
export function placeFileStream(
  storage: FileStorage,
  ownerType: string,
  content: Readable,
): { key: string; done: Promise<PlacedFile> } {
  const key = newKey(ownerType);
  const hash = createHash("sha256");
  let size = 0;
  const counted = new Transform({
    transform(chunk: Buffer, _encoding, next) {
      hash.update(chunk);
      size += chunk.length;
      next(null, chunk);
    },
  });
  // Two halves of one chain, each listening from the first moment: the storage first makes its folder, and an error
  // on either side meanwhile reaches the other instead of the process. The first failure settles `done`, while the
  // storage half may still be making its folder and leave an empty file after the caller removed the key: the folder
  // of the owner goes with it later (exports.build.ts).
  const done = Promise.all([pipeline(content, counted), storage.putStream(key, counted)]).then((): PlacedFile => ({
    key,
    sha256: hash.digest("hex"),
    size,
  }));
  // Handled where it is awaited; until then a rejection must not count as unhandled
  done.catch(() => undefined);
  return { key, done };
}

export async function createFileRecord(
  db: DbOrTx,
  storage: FileStorage,
  file: Omit<NewFile, "content">,
  placed: PlacedFile,
  uploadedBy: string | null,
): Promise<string> {
  const row = await db.storedFile.create({
    data: { ...file, ...placed, storage: storage.name, uploadedBy },
    select: { id: true },
  });
  return row.id;
}

export async function deleteFileRecord(db: DbOrTx, id: string): Promise<void> {
  await db.storedFile.delete({ where: { id } });
}

// What an owner shows: a file taken off it (objects.md П28) stays in the table and is no longer its own
const shownOf = (ownerType: string, ownerId: string) => ({ ownerType, ownerId, removedAt: null });

export async function findLatestFile(db: DbOrTx, ownerType: string, ownerId: string): Promise<StoredFileRow | null> {
  return db.storedFile.findFirst({ where: shownOf(ownerType, ownerId), orderBy: { id: "desc" }, select: FILE_ROW });
}

interface OwnedFileRow extends StoredFileRow {
  uploadedBy: string | null;
  createdAt: Date;
}

const OWNED_FILE_ROW = { ...FILE_ROW, uploadedBy: true, createdAt: true } as const;

// `limit`: what the owner may hold, so that rows put past the app (an import, a hand) never make a list endless
export async function listShownFiles(
  db: DbOrTx,
  ownerType: string,
  ownerId: string,
  limit: number,
): Promise<OwnedFileRow[]> {
  return db.storedFile.findMany({
    where: shownOf(ownerType, ownerId),
    orderBy: { id: "desc" },
    take: limit,
    select: OWNED_FILE_ROW,
  });
}

// `withRemoved`: every file the owner ever got, the measure of the disk it takes
export async function countOwnerFiles(
  db: DbOrTx,
  ownerType: string,
  ownerId: string,
  { withRemoved }: { withRemoved: boolean },
): Promise<number> {
  return db.storedFile.count({ where: withRemoved ? { ownerType, ownerId } : shownOf(ownerType, ownerId) });
}

export async function findShownFile(
  db: DbOrTx,
  ownerType: string,
  ownerId: string,
  id: string,
): Promise<StoredFileRow | null> {
  return db.storedFile.findFirst({ where: { id, ...shownOf(ownerType, ownerId) }, select: FILE_ROW });
}

// False: the file is not this owner's or is already off it. Holds without a lock too, and never touches another owner.
export async function markFileRemoved(
  db: DbOrTx,
  file: { ownerType: string; ownerId: string; id: string },
  removedBy: string | null,
): Promise<boolean> {
  const { count } = await db.storedFile.updateMany({
    where: { id: file.id, ...shownOf(file.ownerType, file.ownerId) },
    data: { removedAt: new Date(), removedBy },
  });
  return count === 1;
}

// Every row of an owner that goes away itself, those taken off it too: the keys come back for the storage to follow
export async function deleteOwnerFiles(db: DbOrTx, ownerType: string, ownerId: string): Promise<string[]> {
  const rows = await db.storedFile.findMany({ where: { ownerType, ownerId }, select: { key: true } });
  if (rows.length === 0) return [];
  await db.storedFile.deleteMany({ where: { ownerType, ownerId } });
  return rows.map(({ key }) => key);
}

// The newest file of each owner: what a list shows beside each row
export async function findLatestFileNames(
  db: DbOrTx,
  ownerType: string,
  ownerIds: string[],
): Promise<Map<string, string>> {
  const rows = await db.storedFile.findMany({
    where: { ownerType, ownerId: { in: ownerIds }, removedAt: null },
    orderBy: { id: "desc" },
    distinct: ["ownerId"],
    select: { ownerId: true, originalName: true },
  });
  return new Map(rows.map((row) => [row.ownerId, row.originalName]));
}
