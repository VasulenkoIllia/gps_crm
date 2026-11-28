import { access, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ObjectFileList } from "@gps_crm/shared";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbClient } from "../../core/db/client.js";
import { connectTestAppDatabase, connectTestDatabase } from "../../core/db/test-database.js";
import { testConfig } from "../../core/test-app.js";
import { api } from "../../test-auth.js";
import { uploadFileTo } from "../../test-clients.js";
import { XLSX_PARTS, zipOf } from "../../test-zip.js";
import { createReason, resetObjects, setScope, startObjectApi, TODAY, type ObjectApi } from "../../test-objects.js";
import { withoutPermission } from "../../test-references.js";

const FILE_TEXT = "Завантажте фото, PDF або таблицю Excel .xlsx без макросів, до 20 МБ";
const XLS = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Buffer.alloc(1024)]);
const PDF = Buffer.from("%PDF-1.7\nакт встановлення");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const OVER_LIMIT = Buffer.concat([Buffer.from("%PDF-1.7"), Buffer.alloc(21 * 1024 * 1024)]);
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const FILES_MAX = 20;
const FILES_TOTAL_MAX = 100;

async function workbook(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.addWorksheet("Датчики").addRow(["Серійний номер", "Місце"]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

describe("files of an object (О2 п. 17)", () => {
  const owner: DbClient = connectTestDatabase();
  const db: DbClient = connectTestAppDatabase();
  let client: ObjectApi;
  let objectId: string;

  const upload = (name: string, content: Buffer, id = objectId) =>
    uploadFileTo(client, `/objects/${id}/files`, name, content);
  const list = async (id = objectId) => (await client.call("GET", `/objects/${id}/files`)).json<ObjectFileList>().items;
  const readFile = (fileId: string, query = "", id = objectId) =>
    client.call("GET", `/objects/${id}/files/${fileId}${query}`);
  const remove = (fileId: string, id = objectId) => client.call("POST", `/objects/${id}/files/${fileId}/remove`, {});
  const onDisk = async (key: string) =>
    access(join(testConfig().files.dir, key)).then(
      () => true,
      () => false,
    );
  // Rows without content, for the limits: uploading twenty would spend the limit of requests of the route
  const fillFiles = (count: number, removedAt: Date | null = null) =>
    owner.storedFile.createMany({
      data: Array.from({ length: count }, (_, index) => ({
        removedAt,
        storage: "local",
        key: `object/test/${objectId}-${index}`,
        originalName: `фото ${index}.jpg`,
        mime: "image/jpeg",
        size: 1,
        sha256: "-",
        ownerType: "object",
        ownerId: objectId,
      })),
    });

  beforeAll(async () => {
    client = await startObjectApi(db, owner);
  });

  beforeEach(async () => {
    await resetObjects(client, owner);
    await rm(testConfig().files.dir, { recursive: true, force: true });
    objectId = await client.createObject();
  });

  afterAll(async () => {
    await client.app.close();
    await db.$disconnect();
    await owner.$disconnect();
  });

  it("keeps a photo, a PDF and a table, newest first, with who added each", async () => {
    expect((await upload("місце.jpg", JPEG)).statusCode).toBe(204);
    expect((await upload("акт.pdf", PDF)).statusCode).toBe(204);
    expect((await upload("датчики.xlsx", await workbook())).statusCode).toBe(204);

    const files = await list();

    expect(files.map(({ name, mime }) => [name, mime])).toEqual([
      ["датчики.xlsx", XLSX_MIME],
      ["акт.pdf", "application/pdf"],
      ["місце.jpg", "image/jpeg"],
    ]);
    expect(files[2]).toMatchObject({ size: JPEG.length, uploadedByName: expect.any(String) as string });
  });

  it("shows a photo in the browser and gives a table only to save, each in the journal of actions", async () => {
    await upload("місце.jpg", JPEG);
    await upload("датчики.xlsx", await workbook());
    const [table, photo] = await list();

    const shown = await readFile(photo?.id ?? "", "?disposition=inline");
    const saved = await readFile(table?.id ?? "", "?disposition=inline");

    expect(shown.headers["content-type"]).toBe("image/jpeg");
    expect(shown.headers["content-disposition"]).toContain("inline;");
    expect(shown.headers["cache-control"]).toBe("private, no-store");
    expect(shown.headers["x-content-type-options"]).toBe("nosniff");
    expect(shown.rawPayload.equals(JPEG)).toBe(true);
    expect(saved.headers["content-disposition"]).toContain("attachment;");
    expect(saved.headers["content-type"]).toBe(XLSX_MIME);
    expect(await client.journal("object.file_viewed")).toMatchObject([{ entityId: objectId }]);
    expect(await client.journal("object.file_downloaded")).toMatchObject([{ entityId: objectId }]);
    // D92: a look at a file is in the journal of actions and not in the card of the object
    const card = (await client.call("GET", `/objects/${objectId}/activity`)).json<{ items: { action: string }[] }>();
    const actions = card.items.map(({ action }) => action);
    expect(actions).toContain("object.file_uploaded");
    expect(actions).not.toContain("object.file_viewed");
    expect(actions).not.toContain("object.file_downloaded");
  });

  it("trusts the content and not the name, and refuses a table with macros", async () => {
    const page = await upload("фото.jpg", Buffer.from("<html><script>alert(1)</script></html>"));
    const macros = await upload("таблиця.xlsx", zipOf([...XLSX_PARTS, "xl/vbaProject.bin"]));
    const oldExcel = await upload("таблиця.xls", XLS);
    const pdfAsPhoto = await upload("фото.jpg", PDF);

    expect(page.statusCode).toBe(422);
    expect(page.json()).toMatchObject({ code: "file_refused", fieldErrors: { file: FILE_TEXT } });
    expect(macros.statusCode).toBe(422);
    expect(oldExcel.statusCode).toBe(422);
    expect(pdfAsPhoto.statusCode).toBe(204);
    // The name ends as what the file is, and nothing invisible turns it around
    expect((await list()).map(({ name, mime }) => [name, mime])).toEqual([["фото.pdf", "application/pdf"]]);
    await upload("місце\u202egpj.exe", JPEG);
    expect((await list())[0]?.name).toBe("місцеgpj.jpg");
  });

  it("refuses a file over 20 MB and a request with no file, and keeps nothing", async () => {
    const big = await upload("великий.pdf", OVER_LIMIT);
    const empty = await client.call("POST", `/objects/${objectId}/files`, {});

    expect(big.statusCode).toBe(422);
    expect(big.json()).toMatchObject({ fieldErrors: { file: FILE_TEXT } });
    expect(empty.statusCode).toBe(422);
    expect(await owner.storedFile.count()).toBe(0);
  });

  it("takes up to 20 files, and a place freed by taking one off", async () => {
    await fillFiles(FILES_MAX);

    const full = await upload("ще.pdf", PDF);
    const [first] = await list();
    await remove(first?.id ?? "");
    const freed = await upload("ще.pdf", PDF);

    expect(full.statusCode).toBe(409);
    expect(full.json()).toMatchObject({ code: "files_full", fieldErrors: { file: expect.any(String) as string } });
    expect(freed.statusCode).toBe(204);
    expect(await list()).toHaveLength(FILES_MAX);
  });

  it("takes no more than 100 files ever, those taken off too, and writes nothing to the disk past that", async () => {
    await fillFiles(FILES_TOTAL_MAX - 1, new Date());
    expect((await upload("сотий.pdf", PDF)).statusCode).toBe(204);
    const [kept] = await list();
    await remove(kept?.id ?? "");

    const refused = await upload("ще.pdf", PDF);

    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: "files_total_full",
      fieldErrors: { file: expect.any(String) as string },
    });
    expect(await list()).toEqual([]);
    expect(await owner.storedFile.count({ where: { ownerId: objectId, sha256: { not: "-" } } })).toBe(1);
  });

  it("lets only one of two uploads at once take the last place, and leaves no file of the other", async () => {
    await fillFiles(FILES_MAX - 1);

    const answers = await Promise.all([upload("перший.pdf", PDF), upload("другий.pdf", PDF)]);

    expect(answers.map(({ statusCode }) => statusCode).sort()).toEqual([204, 409]);
    expect(await list()).toHaveLength(FILES_MAX);
    const placed = await owner.storedFile.findMany({ where: { ownerId: objectId, sha256: { not: "-" } } });
    expect(placed).toHaveLength(1);
  });

  it("takes a file off the card and keeps it on the disk, with who and when", async () => {
    await upload("помилкове.jpg", JPEG);
    const [file] = await list();
    const fileId = file?.id ?? "";

    const removed = await remove(fileId);
    const again = await remove(fileId);

    expect(removed.statusCode).toBe(204);
    expect(again.statusCode).toBe(404);
    expect(await list()).toEqual([]);
    expect((await readFile(fileId)).statusCode).toBe(404);
    const row = await owner.storedFile.findUniqueOrThrow({ where: { id: fileId } });
    expect(row.removedAt).not.toBeNull();
    expect(row.removedBy).not.toBeNull();
    expect(await onDisk(row.key)).toBe(true);
    expect(await client.journal("object.file_removed")).toMatchObject([{ entityId: objectId }]);
  });

  it("shows the files of an archived object and takes none on or off", async () => {
    await upload("місце.jpg", JPEG);
    const [file] = await list();
    const reasonId = await createReason(client);
    await client.call("POST", `/objects/${objectId}/status`, { status: "disconnected", validFrom: TODAY, reasonId });
    expect((await client.call("POST", `/objects/${objectId}/archive`, {})).statusCode).toBe(204);

    const added = await upload("ще.pdf", PDF);
    const removed = await remove(file?.id ?? "");

    expect(added.statusCode).toBe(409);
    expect(added.json()).toMatchObject({ code: "record_archived" });
    expect(removed.statusCode).toBe(409);
    expect(await list()).toHaveLength(1);
    expect((await readFile(file?.id ?? "")).statusCode).toBe(200);
  });

  it("holds to the permissions and to the level `own`, and to the object the file belongs to", async () => {
    await upload("місце.jpg", JPEG);
    const [file] = await list();
    const other = await client.createObject();
    const stranger = await owner.user.create({
      data: {
        email: `stranger-${objectId}@example.test`,
        fullName: "Інший",
        status: "active",
        role: { connect: { key: "manager" } },
      },
    });

    const forbidden = await withoutPermission(owner, "objects.write", () => upload("ще.pdf", PDF));
    const foreignFile = await readFile(file?.id ?? "", "", other);
    await owner.subscriber.update({ where: { id: client.subscriberId }, data: { managerId: stranger.id } });
    await owner.monitoredObject.updateMany({ data: { managerId: stranger.id } });
    await setScope(owner, "objects.read", "own");
    try {
      expect((await client.call("GET", `/objects/${objectId}/files`)).statusCode).toBe(404);
      expect((await readFile(file?.id ?? "")).statusCode).toBe(404);
    } finally {
      await setScope(owner, "objects.read", "all");
    }

    expect(forbidden.statusCode).toBe(403);
    expect(foreignFile.statusCode).toBe(404);
  });

  it("deletes the files of an object made by mistake together with it, those taken off too", async () => {
    await upload("місце.jpg", JPEG);
    await upload("помилкове.jpg", JPEG);
    const files = await list();
    await remove(files[0]?.id ?? "");
    const keys = (await owner.storedFile.findMany({ where: { ownerId: objectId } })).map(({ key }) => key);

    const deleted = await client.call("DELETE", `/objects/${objectId}`);

    expect(deleted.statusCode).toBe(204);
    expect(keys).toHaveLength(2);
    expect(await owner.storedFile.count({ where: { ownerId: objectId } })).toBe(0);
    for (const key of keys) expect(await onDisk(key)).toBe(false);
  });

  it("answers no HEAD for a file, so a look at its headers is no download in the journal", async () => {
    await upload("місце.jpg", JPEG);
    const [file] = await list();

    const head = await api(client.app, "HEAD", `/objects/${objectId}/files/${file?.id ?? ""}`, {
      cookie: client.cookie,
    });

    expect(head.statusCode).toBe(404);
    expect(await client.journal("object.file_downloaded")).toEqual([]);
  });
});
