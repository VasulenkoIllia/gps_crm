import { describe, expect, it } from "vitest";
import { cleanFileName, nameForType } from "./file-name.js";
import { XLSX_MIME } from "./spreadsheet-type.js";

describe("the name of a file", () => {
  it("keeps the last part of a path and drops what cannot be seen", () => {
    expect(cleanFileName("C:/Users/менеджер/фото.jpg")).toBe("фото.jpg");
    expect(cleanFileName("фото\u202egpj.exe")).toBe("фотоgpj.exe");
    expect(cleanFileName("акт\u0000\n.pdf")).toBe("акт.pdf");
    expect(cleanFileName("  \u200f ")).toBe("файл");
  });

  it("cuts a long name by characters and never through half of one", () => {
    const name = `😀${"а".repeat(255)}`;

    const cut = cleanFileName(name);

    expect(Array.from(cut)).toHaveLength(255);
    expect(cut.isWellFormed()).toBe(true);
    expect(cleanFileName(`${"😀".repeat(300)}.jpg`).isWellFormed()).toBe(true);
  });

  it("ends a name as the file turned out to be", () => {
    expect(nameForType("фото.html", "image/jpeg")).toBe("фото.jpg");
    expect(nameForType("скан", "application/pdf")).toBe("скан.pdf");
    expect(nameForType("Фото.JPEG", "image/jpeg")).toBe("Фото.JPEG");
    expect(nameForType("датчики.xlsm", XLSX_MIME)).toBe("датчики.xlsx");
    expect(Array.from(nameForType(`${"а".repeat(255)}.html`, "image/png"))).toHaveLength(255);
  });
});
