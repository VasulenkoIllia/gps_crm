import { basename, extname } from "node:path";
import { XLSX_MIME } from "./spreadsheet-type.js";

const NAME_MAX_LENGTH = 255;
// Control characters and the marks that turn text around: «фото\u202Egpj.exe» reads as «фотоexe.jpg»
const UNSAFE_CHARACTERS = /[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
const NAMELESS = "файл";

function lastCodePoints(text: string, count: number): string {
  // By code points: a cut between the two halves of an emoji leaves half a character, which the journal refuses
  return Array.from(text).slice(-count).join("");
}

// The name a browser sends reaches a header, the journal and a disk of a colleague: no path, nothing invisible
export function cleanFileName(name: string): string {
  const clean = lastCodePoints(basename(name).replace(UNSAFE_CHARACTERS, "").trim(), NAME_MAX_LENGTH);
  return clean || NAMELESS;
}

const EXTENSIONS: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/webp": [".webp"],
  [XLSX_MIME]: [".xlsx"],
};

// A file is kept and given back under a name that says what it is: «фото.html» of a JPEG is saved as «фото.jpg»
export function nameForType(name: string, mime: string): string {
  const allowed = EXTENSIONS[mime];
  if (!allowed) return name;
  const extension = extname(name);
  if (allowed.includes(extension.toLowerCase())) return name;
  const [canonical = ""] = allowed;
  const base = extension ? name.slice(0, -extension.length) : name;
  return `${Array.from(base)
    .slice(0, NAME_MAX_LENGTH - canonical.length)
    .join("")}${canonical}`;
}
