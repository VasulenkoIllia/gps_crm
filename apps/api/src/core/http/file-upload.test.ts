import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { AppError } from "../errors.js";
import { FILES_READ_AT_ONCE, readFileUpload } from "./file-upload.js";

// A form whose file arrives only when the test says so, as a slow upload does
function slowUpload(fileName: string) {
  let arrive: (content: Buffer) => void = () => undefined;
  const content = new Promise<Buffer>((resolve) => {
    arrive = resolve;
  });
  const request = { file: () => Promise.resolve({ filename: fileName, toBuffer: () => content }) };
  return { request: request as unknown as FastifyRequest, arrive };
}

const refused = () => new AppError(422, "file_refused", "Не той файл");

describe("reading an uploaded file", () => {
  it("reads a few files at once and turns the next one away until one of them is read", async () => {
    const uploads = Array.from({ length: FILES_READ_AT_ONCE }, (_, index) => slowUpload(`${index}.pdf`));
    const reading = uploads.map(({ request }) => readFileUpload(request, refused));

    await expect(readFileUpload(slowUpload("зайвий.pdf").request, refused)).rejects.toMatchObject({
      statusCode: 429,
      code: "uploads_busy",
    });

    uploads[0]?.arrive(Buffer.from("%PDF"));
    await expect(reading[0]).resolves.toMatchObject({ fileName: "0.pdf" });
    const next = slowUpload("наступний.pdf");
    const nextReading = readFileUpload(next.request, refused);
    next.arrive(Buffer.from("%PDF"));
    await expect(nextReading).resolves.toMatchObject({ fileName: "наступний.pdf" });

    for (const upload of uploads.slice(1)) upload.arrive(Buffer.from("%PDF"));
    await Promise.all(reading);
  });

  it("frees its place when a form fails", async () => {
    const broken = { file: () => Promise.reject(Object.assign(new Error("cut"), { code: "FST_REQ_FILE_TOO_LARGE" })) };
    for (let attempt = 0; attempt <= FILES_READ_AT_ONCE; attempt += 1) {
      await expect(readFileUpload(broken as unknown as FastifyRequest, refused)).rejects.toMatchObject({
        code: "file_refused",
      });
    }
  });
});
