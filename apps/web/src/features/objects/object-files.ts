import { OBJECT_FILE_MAX_BYTES, OBJECT_FILE_TEXT, OBJECT_FILES_FULL_TEXT } from "@gps_crm/shared";
import { ApiError } from "../../lib/api";
import { errorMessage } from "../../ui";
import { uploadObjectFile } from "./objects.api";

// objects.md П28: what the picker offers. The types first, so that a phone offers its camera and turns a HEIC photo
// into JPEG; the server decides by the content.
export const OBJECT_FILE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".pdf",
  ".xlsx",
].join(",");
const OBJECT_FILE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".pdf", ".xlsx"];
// The object takes no more: every file after this answer would get the same one
const FULL_CODES = ["files_full", "files_total_full"];
const SHOWN_NAMES = 3;
// A list of names takes longer to read than the 3 seconds of a plain message
export const PROBLEM_MESSAGE_SECONDS = 10;

// What a form can tell before a file goes: too big, or not a type the object takes by its name
export function objectFileProblem(file: File): string | null {
  const name = file.name.toLowerCase();
  const isKnownType = OBJECT_FILE_EXTENSIONS.some((extension) => name.endsWith(extension));
  return file.size > OBJECT_FILE_MAX_BYTES || !isKnownType ? OBJECT_FILE_TEXT : null;
}

export interface UploadOutcome {
  added: number;
  failed: number;
  // The names of the files that did not go, by the reason each got
  problems: Map<string, string[]>;
}

interface UploadOptions {
  // Places left on the card: the files past them are not sent at all
  free: number;
  onProgress?: (done: number, total: number) => void;
  // The request itself; a test puts its own here
  send?: (objectId: string, file: File) => Promise<void>;
}

// One after another: the server takes one file a request. Once the object is full the rest are not sent.
export async function uploadObjectFiles(
  objectId: string,
  files: File[],
  { free, onProgress, send = uploadObjectFile }: UploadOptions,
): Promise<UploadOutcome> {
  const outcome: UploadOutcome = { added: 0, failed: 0, problems: new Map() };
  const refuse = (reason: string, name: string) => {
    outcome.failed += 1;
    outcome.problems.set(reason, [...(outcome.problems.get(reason) ?? []), name]);
  };
  let fullText: string | null = null;
  // Only a file that went takes a place: one refused before it leaves its place to the next
  let left = free;
  for (const [index, file] of files.entries()) {
    onProgress?.(index, files.length);
    const refusal = fullText ?? (left <= 0 ? OBJECT_FILES_FULL_TEXT : null) ?? objectFileProblem(file);
    if (refusal) {
      refuse(refusal, file.name);
      continue;
    }
    try {
      await send(objectId, file);
      outcome.added += 1;
      left -= 1;
    } catch (error) {
      if (error instanceof ApiError && FULL_CODES.includes(error.code)) fullText = error.message;
      refuse(errorMessage(error), file.name);
    }
  }
  onProgress?.(files.length, files.length);
  return outcome;
}

// «a.jpg, b.jpg і ще 2: причина»: a reason once, however many files got it
export function problemsText({ problems }: UploadOutcome): string {
  return [...problems]
    .map(([reason, names]) => {
      const more = names.length - SHOWN_NAMES;
      return `${names.slice(0, SHOWN_NAMES).join(", ")}${more > 0 ? ` і ще ${more}` : ""}: ${reason}`;
    })
    .join("; ");
}

// «не завантажились 2 з 5: …» or, when none went, «файли не завантажились: …»
export function notLoadedText(outcome: UploadOutcome): string {
  const total = outcome.added + outcome.failed;
  const lead = outcome.added > 0 ? `не завантажились ${outcome.failed} з ${total}` : "файли не завантажились";
  return `${lead}: ${problemsText(outcome)}`;
}
