import { OBJECT_FILES_FULL_TEXT } from "@gps_crm/shared";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import { notLoadedText, objectFileProblem, problemsText, uploadObjectFiles } from "./object-files";

const TYPE_TEXT = "Завантажте фото, PDF або таблицю Excel .xlsx без макросів, до 20 МБ";
const fileOf = (name: string, size = 1) => new File([new Uint8Array(size)], name);

describe("uploadObjectFiles", () => {
  it("sends the files one after another and counts each, with the progress", async () => {
    const sent: string[] = [];
    const progress: string[] = [];

    const outcome = await uploadObjectFiles("o-1", [fileOf("а.jpg"), fileOf("б.pdf")], {
      free: 20,
      onProgress: (done, total) => progress.push(`${done}/${total}`),
      send: (objectId, file) => {
        sent.push(`${objectId}:${file.name}`);
        return Promise.resolve();
      },
    });

    expect(sent).toEqual(["o-1:а.jpg", "o-1:б.pdf"]);
    expect(outcome).toMatchObject({ added: 2, failed: 0 });
    expect(progress).toEqual(["0/2", "1/2", "2/2"]);
  });

  it("sends no file too big or of another type, and no file past the places left", async () => {
    const sent: string[] = [];
    const files = [fileOf("великий.pdf", 21 * 1024 * 1024), fileOf("фото.heic"), fileOf("а.jpg"), fileOf("б.jpg")];

    const outcome = await uploadObjectFiles("o-1", files, {
      free: 1,
      send: (_id, file) => {
        sent.push(file.name);
        return Promise.resolve();
      },
    });

    expect(sent).toEqual(["а.jpg"]);
    expect(outcome.problems).toEqual(
      new Map([
        [TYPE_TEXT, ["великий.pdf", "фото.heic"]],
        [OBJECT_FILES_FULL_TEXT, ["б.jpg"]],
      ]),
    );
  });

  it("leaves the place of a refused file to the next one", async () => {
    const sent: string[] = [];
    const answers = [new ApiError(422, "file_refused", "Не той файл")];

    const outcome = await uploadObjectFiles(
      "o-1",
      ["акт.docx", "а.jpg", "б.jpg", "в.jpg"].map((name) => fileOf(name)),
      {
        free: 2,
        send: (_id, file) => {
          sent.push(file.name);
          const answer = answers.shift();
          return answer ? Promise.reject(answer) : Promise.resolve();
        },
      },
    );

    expect(sent).toEqual(["а.jpg", "б.jpg", "в.jpg"]);
    expect(outcome).toMatchObject({ added: 2, failed: 2 });
    expect(outcome.problems).toEqual(
      new Map([
        [TYPE_TEXT, ["акт.docx"]],
        ["Не той файл", ["а.jpg"]],
      ]),
    );
  });

  it("goes on past a refused file and stops sending once the object is full", async () => {
    const sent: string[] = [];
    const answers = [new ApiError(422, "file_refused", "Не той файл"), new ApiError(409, "files_full", "Уже 20")];

    const outcome = await uploadObjectFiles(
      "o-1",
      ["а.jpg", "б.jpg", "в.jpg", "г.jpg"].map((name) => fileOf(name)),
      {
        free: 20,
        send: (_id, file) => {
          sent.push(file.name);
          const answer = answers.shift();
          return answer ? Promise.reject(answer) : Promise.resolve();
        },
      },
    );

    expect(sent).toEqual(["а.jpg", "б.jpg"]);
    expect(outcome).toMatchObject({ added: 0, failed: 4 });
    expect(outcome.problems.get("Уже 20")).toEqual(["б.jpg", "в.jpg", "г.jpg"]);
  });
});

describe("the text of the files that did not go", () => {
  it("says a reason once and names three files at most", () => {
    const outcome = { added: 1, failed: 5, problems: new Map([["Причина", ["а", "б", "в", "г", "ґ"]]]) };

    expect(problemsText(outcome)).toBe("а, б, в і ще 2: Причина");
    expect(notLoadedText(outcome)).toBe("не завантажились 5 з 6: а, б, в і ще 2: Причина");
    expect(notLoadedText({ ...outcome, added: 0 })).toBe("файли не завантажились: а, б, в і ще 2: Причина");
  });

  it("knows a file by its name and size before it goes", () => {
    expect(objectFileProblem(fileOf("Фото.JPG"))).toBeNull();
    expect(objectFileProblem(fileOf("таблиця.xls"))).toBe(TYPE_TEXT);
  });
});
