import { z } from "zod";
import { versionField } from "./references.ts";

const NAME_MAX_LENGTH = 100;
const LONG_VALUE = "Занадто довге значення";
const NAME_REQUIRED = "Вкажіть назву серії";
const NUMBER_TEXT = "Вкажіть номер від 1000";
const RANGE_TEXT = "Кінець діапазону раніше за початок";
const PROGRAM_TEXT = "Оберіть програму";
const PREFIX_TEXT = "До 3 латинських літер, наприклад U, або нічого";
const CODE_TEXT =
  "ID: до 3 латинських літер і число від 4 цифр без нуля на початку, наприклад U10001, або від 2 до 20 латинських літер";
// The smallest number of an ID: four digits, as the old IDs of the client have (К1 of D93, subscribers.md П23)
export const ID_SERIES_MIN = 1_000;
// A number of a series goes through the API as a number
export const ID_SERIES_MAX = 999_999_999_999_999;
const CODE_DIGITS_MAX = 15;
const PREFIX_FORMAT = /^[A-Z]{0,3}$/;
// К1, К2 of D93: the letters of a program, then the number. К13 of D94: or letters alone, as an old client of the
// client's table has the name of its company for an ID. The same rule as the checks of the base.
const CODE_FORMAT = /^(?:[A-Z]{0,3}[1-9]\d{3,14}|[A-Z]{2,20})$/;
export const CODE_SORT_FORMAT = /^(?:[A-Z]{0,3}\d{15}|[A-Z]{2,20}0{15})$/;

// As a person types it: a space or small letters are no other ID. Only the Latin ones go up: toUpperCase turns «ß» into
// «SS», and an ID has no letters but A-Z
export function normalizeSubscriberCode(text: string): string {
  return text.replace(/\s+/g, "").replace(/[a-z]/g, (letter) => letter.toUpperCase());
}

// The ID a query is, or null: the query then looks for something else
export function subscriberCodeOf(text: string): string | null {
  const code = normalizeSubscriberCode(text);
  return CODE_FORMAT.test(code) ? code : null;
}

// D93, К1 (owner, 26.11.2026): a search finds a client by any part of its ID, as a name by any part of it. From 3 characters:
// the end of the letters and the start of the number at most, «F70», «0001», as any piece of an ID is. К13 of D94: or
// letters alone, a piece of an ID of letters, «ERRA» of «TERRA»
export const CODE_SEARCH_MIN = 3;
const CODE_PART_FORMAT = /^(?:[A-Z]{0,3}\d{1,15}|[A-Z]{3,20})$/;

// The part of an ID a search query is, or null
export function subscriberCodePartOf(text: string): string | null {
  const part = normalizeSubscriberCode(text);
  return part.length >= CODE_SEARCH_MIN && CODE_PART_FORMAT.test(part) ? part : null;
}

// A list of matches goes by ID for a part of one with a digit, so the ID typed whole comes first. A word of Latin letters
// alone is more often a name, and its matches keep the order of names (К13 of D94).
export function isCodeOrderQuery(text: string): boolean {
  return /\d/.test(text) && subscriberCodePartOf(text) !== null;
}

export const subscriberCodeSchema = z
  .string({ error: CODE_TEXT })
  .transform(normalizeSubscriberCode)
  .refine((code) => CODE_FORMAT.test(code), CODE_TEXT);

// The order of the list by ID: the letters, then the number by its value, so F7001 goes before F70001. An ID of letters
// alone takes the number 0: TERRA goes after every T with a number (К13 of D94)
export function subscriberCodeSortKey(code: string): string {
  const digits = /\d+$/.exec(code)?.[0] ?? "";
  return code.slice(0, code.length - digits.length) + digits.padStart(CODE_DIGITS_MAX, "0");
}

export function seriesCode(prefix: string, number: number): string {
  return `${prefix}${number}`;
}

export const SUBSCRIBER_TYPE_KEYS = ["B2C", "B2B", "B2G"] as const;
export type SubscriberType = (typeof SUBSCRIBER_TYPE_KEYS)[number];

export const SUBSCRIBER_TYPES: Record<SubscriberType, string> = {
  B2C: "Фізична особа (B2C)",
  B2B: "Юрособа або ФОП (B2B)",
  B2G: "Держзамовник (B2G)",
};

// A list has no room for the brackets, and B2B means nothing to whoever reads it (manual test 05.11.2026)
export const SUBSCRIBER_TYPE_SHORT: Record<SubscriberType, string> = {
  B2C: "Фізособа",
  B2B: "Юрособа / ФОП",
  B2G: "Держзамовник",
};

export const seriesNumberSchema = z
  .number({ error: NUMBER_TEXT })
  .int(NUMBER_TEXT)
  .min(ID_SERIES_MIN, NUMBER_TEXT)
  .max(ID_SERIES_MAX, NUMBER_TEXT);

export const seriesPrefixSchema = z
  .string({ error: PREFIX_TEXT })
  .transform(normalizeSubscriberCode)
  .refine((prefix) => PREFIX_FORMAT.test(prefix), PREFIX_TEXT);

export const seriesNameSchema = z
  .string({ error: NAME_REQUIRED })
  .trim()
  .min(1, NAME_REQUIRED)
  .max(NAME_MAX_LENGTH, LONG_VALUE);

interface SeriesRange {
  rangeFrom: number;
  rangeTo: number;
  nextNumber: number;
}

export function nextNumberText({ rangeFrom, rangeTo }: Pick<SeriesRange, "rangeFrom" | "rangeTo">): string {
  return `Наступний номер має бути в межах від ${rangeFrom} до ${rangeTo}`;
}

// One past the end is a series used up: it may still be saved, say to rename it, and it issues nothing
const refineRange = (series: SeriesRange, context: z.RefinementCtx) => {
  if (series.rangeFrom > series.rangeTo) {
    context.addIssue({ code: "custom", path: ["rangeTo"], message: RANGE_TEXT });
    return;
  }
  if (series.nextNumber < series.rangeFrom || series.nextNumber > series.rangeTo + 1) {
    context.addIssue({ code: "custom", path: ["nextNumber"], message: nextNumberText(series) });
  }
};

const seriesFields = {
  name: seriesNameSchema,
  programId: z.uuid(PROGRAM_TEXT),
  prefix: seriesPrefixSchema,
  rangeFrom: seriesNumberSchema,
  rangeTo: seriesNumberSchema,
  nextNumber: seriesNumberSchema,
  // A set in the end. A type named here that sits in another series of the program moves over (D62).
  types: z.array(z.enum(SUBSCRIBER_TYPE_KEYS)).transform((types) => [...new Set(types)]),
};

// No letters unless asked for on a new series; a change names them every time, so a request without them is no reset
export const idSeriesCreateSchema = z
  .strictObject({ ...seriesFields, prefix: seriesPrefixSchema.default("") })
  .superRefine(refineRange);
export type IdSeriesCreate = z.infer<typeof idSeriesCreateSchema>;

export const idSeriesUpdateSchema = z.strictObject({ ...seriesFields, ...versionField }).superRefine(refineRange);
export type IdSeriesUpdate = z.infer<typeof idSeriesUpdateSchema>;

const idSeriesSchema = z.strictObject({
  id: z.string(),
  version: z.number(),
  name: z.string(),
  programId: z.string(),
  programName: z.string(),
  prefix: z.string(),
  rangeFrom: z.number(),
  rangeTo: z.number(),
  nextNumber: z.number(),
  types: z.array(z.enum(SUBSCRIBER_TYPE_KEYS)),
  numbersLeft: z.number(),
});
export type IdSeries = z.infer<typeof idSeriesSchema>;

export const idSeriesListSchema = z.strictObject({ items: z.array(idSeriesSchema) });
export type IdSeriesList = z.infer<typeof idSeriesListSchema>;
