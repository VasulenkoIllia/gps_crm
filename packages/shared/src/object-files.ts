import { z } from "zod";
import { CONTRACT_FILE_MAX_BYTES, contractFileQuerySchema } from "./contracts.ts";

// О2 п. 17 of D93: photos of the place of installation, tables and PDF on an object (objects.md П28)

const INVALID_ID = "Некоректний ідентифікатор";

// One limit of a form of a file for the whole app (app.ts): a contract and an object take the same
export const OBJECT_FILE_MAX_BYTES = CONTRACT_FILE_MAX_BYTES;
export const OBJECT_FILES_MAX = 20;
// Shown and taken off together: a file taken off stays on the disk, so taking off frees no disk (owner, 26.11.2026)
export const OBJECT_FILES_TOTAL_MAX = 100;
export const OBJECT_FILE_TEXT = "Завантажте фото, PDF або таблицю Excel .xlsx без макросів, до 20 МБ";
export const OBJECT_FILES_FULL_TEXT = `В об'єкта вже ${OBJECT_FILES_MAX} файлів: приберіть зайвий, щоб додати новий`;
export const OBJECT_FILES_TOTAL_TEXT = `До об'єкта вже завантажено ${OBJECT_FILES_TOTAL_MAX} файлів разом із прибраними: більше додати не можна`;
export const OBJECT_FILE_HINT = `Фото, PDF або Excel .xlsx до 20 МБ, до ${OBJECT_FILES_MAX} файлів`;

// A browser shows these itself; a table it can only save
const VIEWABLE_MIMES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];

export function isViewableFile(mime: string): boolean {
  return VIEWABLE_MIMES.includes(mime);
}

export const objectFileSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  uploadedAt: z.string(),
  uploadedByName: z.string().nullable(),
});
export type ObjectFile = z.infer<typeof objectFileSchema>;

export const objectFileListSchema = z.strictObject({ items: z.array(objectFileSchema) });
export type ObjectFileList = z.infer<typeof objectFileListSchema>;

export const objectFileParamsSchema = z.strictObject({
  id: z.uuid(INVALID_ID),
  fileId: z.uuid(INVALID_ID),
});

// The same question as for the file of a contract: to look at it or to save it
export const objectFileQuerySchema = contractFileQuerySchema;
