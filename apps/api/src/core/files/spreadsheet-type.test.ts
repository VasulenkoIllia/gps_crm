import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { XLSX_PARTS as PARTS, zipOf } from "../../test-zip.js";
import { detectSpreadsheetType, XLSX_MIME } from "./spreadsheet-type.js";

const END_SIZE = 22;

// A table with macros whose comment holds the list of a clean one and a second end record pointing at it: a check that
// takes the last end record it meets reads the clean list
function withHiddenList(hiddenCommentLength: number): Buffer {
  const real = zipOf([...PARTS, "xl/vbaProject.bin"]);
  const clean = zipOf(PARTS);
  const cleanEnd = clean.length - END_SIZE;
  const list = clean.subarray(clean.readUInt32LE(cleanEnd + 16), cleanEnd);
  const hiddenEnd = Buffer.from(clean.subarray(cleanEnd));
  hiddenEnd.writeUInt32LE(real.length, 16);
  hiddenEnd.writeUInt16LE(hiddenCommentLength, 20);
  real.writeUInt16LE(list.length + END_SIZE, real.length - END_SIZE + 20);
  return Buffer.concat([real, list, hiddenEnd]);
}

async function workbook(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.addWorksheet("Аркуш").addRow(["IMEI", "Місце"]);
  return Buffer.from(await book.xlsx.writeBuffer());
}

describe("the type of a table", () => {
  it("knows an .xlsx written by a real library", async () => {
    expect(detectSpreadsheetType(await workbook())).toEqual({ mime: XLSX_MIME });
  });

  it("knows the parts of a table by the list of the archive, whatever their case", () => {
    expect(detectSpreadsheetType(zipOf(["[CONTENT_TYPES].XML", "XL/Workbook.xml"]))).toEqual({ mime: XLSX_MIME });
  });

  it.each([
    ["VBA macros", "xl/vbaProject.bin"],
    ["VBA macros in capitals", "XL/VBAPROJECT.BIN"],
    ["VBA macros in percent-encoding", "xl/vba%50roject.bin"],
    ["Excel 4.0 macro sheets", "xl/macrosheets/sheet1.xml"],
    ["ActiveX controls", "xl/activeX/activeX1.bin"],
    ["embedded programs", "xl/embeddings/oleObject1.bin"],
  ])("refuses a table with %s", (_name, part) => {
    expect(detectSpreadsheetType(zipOf([...PARTS, part]))).toBeNull();
  });

  it.each([
    ["a backslash", "xl\\macrosheets\\sheet1.xml"],
    ["a broken escape after a good one", "xl/%76baProject.bin%"],
    ["a leading slash", "/xl/activeX/activeX1.bin"],
  ])("refuses active content behind %s", (_name, part) => {
    expect(detectSpreadsheetType(zipOf([...PARTS, part]))).toBeNull();
  });

  it.each([
    ["ends the archive as well", 0],
    ["claims a comment past the end", 0xffff],
  ])("refuses a clean list hidden in the comment of a table with macros, whose end record %s", (_name, length) => {
    expect(detectSpreadsheetType(withHiddenList(length))).toBeNull();
  });

  it("refuses a list with more entries than its end record says", () => {
    const content = zipOf([...PARTS, "xl/vbaProject.bin"]);
    content.writeUInt16LE(PARTS.length, content.length - END_SIZE + 8);
    content.writeUInt16LE(PARTS.length, content.length - END_SIZE + 10);
    expect(detectSpreadsheetType(content)).toBeNull();
  });

  it("refuses names that stand only in the comment of an archive", () => {
    expect(detectSpreadsheetType(zipOf(["word/document.xml"], PARTS.join(" ")))).toBeNull();
  });

  it.each([
    ["a ZIP that is no table", zipOf(["word/document.xml", "[Content_Types].xml"])],
    ["a ZIP cut short", zipOf(PARTS).subarray(0, 60)],
    ["an .xls of Excel 2003", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Buffer.alloc(600)])],
    ["a PDF", Buffer.from("%PDF-1.7")],
    ["nothing", Buffer.alloc(0)],
  ])("refuses %s", (_name, content) => {
    expect(detectSpreadsheetType(content)).toBeNull();
  });
});
