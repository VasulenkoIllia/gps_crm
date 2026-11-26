import type { FastifyRequest } from "fastify";
import { AppError } from "../errors.js";
import { cleanFileName } from "../files/file-name.js";

const MULTIPART_ERROR_PREFIX = "FST_";
// Each file is held in memory whole (up to the multipart limit, twice while its pieces are joined) and the container
// is one. A person sends one file at a time, so only many people at the same moment, or a script, meet this
export const FILES_READ_AT_ONCE = 6;
const BUSY_TEXT = "Сервер зараз приймає інші файли. Спробуйте ще раз за хвилину.";
let readingNow = 0;

export interface FileUpload {
  fileName: string;
  content: Buffer;
}

// The one file of a form, held in memory: the limit of its size is the limit of multipart (app.ts). Whatever goes wrong
// with the form (too big, not a form at all), a person reads the one sentence of the module doc that `refused` gives.
export async function readFileUpload(request: FastifyRequest, refused: () => Error): Promise<FileUpload> {
  if (readingNow >= FILES_READ_AT_ONCE) throw new AppError(429, "uploads_busy", BUSY_TEXT);
  readingNow += 1;
  try {
    const part = await request.file();
    if (!part) throw refused();
    const content = await part.toBuffer();
    return { fileName: cleanFileName(part.filename), content };
  } catch (error) {
    const isMultipartError =
      error instanceof Error && "code" in error && String(error.code).startsWith(MULTIPART_ERROR_PREFIX);
    throw isMultipartError ? refused() : error;
  } finally {
    readingNow -= 1;
  }
}
