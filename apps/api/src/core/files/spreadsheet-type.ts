import type { DetectedFileType } from "./file-type.js";

// An Excel table by what is inside, for the files of an object (objects.md П28). Apart from detectFileType, so that a
// contract keeps taking a PDF or a picture only. Only .xlsx: the old .xls hides Excel 4.0 macros where no light check
// reaches (owner, 26.11.2026). A table with macros or embedded programs is refused: a colleague opens it on a computer.
// A check of what the archive holds, not a guarantee: Excel itself still opens a file from outside in Protected View.

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_ENTRY = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const END_SIZE = 22;
const COMMENT_MAX = 0xffff;
const ZIP64_MARK = 0xffffffff;
const ENTRY_FIXED_SIZE = 46;

// Names of parts are case-insensitive in a package, so they are compared lowercased
const XLSX_PARTS = ["[content_types].xml", "xl/workbook.xml"];
const ACTIVE_CONTENT = ["vbaproject", "xl/macrosheets/", "xl/activex/", "xl/embeddings/"];

// The end record the archive really ends with: its comment runs to the last byte, and no other record does so. A second
// one hidden in a comment would show this check one list and Excel another.
function findEndOfDirectory(content: Buffer): number | null {
  const lowest = Math.max(0, content.length - END_SIZE - COMMENT_MAX);
  let found: number | null = null;
  for (let at = content.length - END_SIZE; at >= lowest; at -= 1) {
    const isEnd =
      content.readUInt32LE(at) === END_OF_DIRECTORY && at + END_SIZE + content.readUInt16LE(at + 20) === content.length;
    if (!isEnd) continue;
    if (found !== null) return null;
    found = at;
  }
  return found;
}

// The central directory is the archive's own list of what it holds: a name written anywhere else (a comment, the
// content of a part) is no part. Null: the list is not where its end says, or is cut short.
function entryNames(content: Buffer): string[] | null {
  const end = findEndOfDirectory(content);
  if (end === null) return null;
  const isOneDisk = content.readUInt16LE(end + 4) === 0 && content.readUInt16LE(end + 6) === 0;
  const count = content.readUInt16LE(end + 10);
  const size = content.readUInt32LE(end + 12);
  const start = content.readUInt32LE(end + 16);
  // The list runs right up to its end record and holds as many entries as the record says, no fewer read and no more
  if (!isOneDisk || content.readUInt16LE(end + 8) !== count || start === ZIP64_MARK || start + size !== end)
    return null;
  const names: string[] = [];
  let at = start;
  for (let index = 0; index < count; index += 1) {
    if (at + ENTRY_FIXED_SIZE > end || content.readUInt32LE(at) !== CENTRAL_ENTRY) return null;
    const nameLength = content.readUInt16LE(at + 28);
    const extraLength = content.readUInt16LE(at + 30);
    const commentLength = content.readUInt16LE(at + 32);
    const nameEnd = at + ENTRY_FIXED_SIZE + nameLength;
    if (nameEnd > end) return null;
    names.push(content.toString("utf8", at + ENTRY_FIXED_SIZE, nameEnd));
    at = nameEnd + extraLength + commentLength;
  }
  return at === end ? names : null;
}

// A name as a reader may take it: each %XX on its own (one broken escape leaves the rest decoded), a backslash as a
// slash, no leading slash or dot, any case
function partName(name: string): string {
  return name
    .replace(/%([0-9a-f]{2})/gi, (_escape, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replaceAll("\\", "/")
    .replace(/^(\.?\/)+/, "")
    .toLowerCase();
}

export function detectSpreadsheetType(content: Buffer): DetectedFileType | null {
  if (content.length < END_SIZE || content.readUInt32LE(0) !== LOCAL_HEADER) return null;
  const names = entryNames(content)?.map(partName);
  if (!names || !XLSX_PARTS.every((part) => names.includes(part))) return null;
  if (names.some((name) => ACTIVE_CONTENT.some((part) => name.includes(part)))) return null;
  return { mime: XLSX_MIME };
}
