import { z } from "zod";
import { OBJECT_STATUS_KEYS } from "./objects.ts";
import { subscriberCountSchema } from "./subscribers.ts";

// Capped as the counts of the lists: a whole table is not counted for a number on a start page (06-quality.md §6.1)
const countSchema = subscriberCountSchema;

// D93, Г1-Г3: the clients of an active program and its objects by status
const programCountsSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  clients: countSchema,
  // Every status of an object, so a new one cannot miss the page; null: the person may not read objects
  objects: z.record(z.enum(OBJECT_STATUS_KEYS), countSchema).nullable(),
});
export type ProgramCounts = z.infer<typeof programCountsSchema>;

// null: the person may not see this, and the page leaves its place out
export const homeSchema = z.strictObject({
  counts: z.strictObject({
    clients: countSchema,
    activeObjects: countSchema.nullable(),
    expiringContracts: countSchema,
  }),
  programs: z.array(programCountsSchema),
});
export type Home = z.infer<typeof homeSchema>;
