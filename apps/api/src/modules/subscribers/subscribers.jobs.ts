import { deriveSubscriberStatus, type ObjectCounts } from "@gps_crm/shared";
import type { DbOrTx } from "../../core/db/client.js";
import type { JobDefinition } from "../../core/jobs/job.js";
import { readObjectFacts } from "./subscribers.queries.js";
import { fixRollup, readRollupPage, type RollupRow } from "./subscribers.repository.js";

const PAGE_SIZE = 1_000;
// Three nights of silence, as auth.cleanup: one missed night is nothing to worry about
const MAX_SILENCE_MS = 3 * 24 * 60 * 60 * 1_000;

// Every count of the facts, so a new one (О3, repair) is compared without a change here
function isOutdated(row: RollupRow, facts: ObjectCounts): boolean {
  const counts = Object.keys(facts) as (keyof ObjectCounts)[];
  return counts.some((count) => row[count] !== facts[count]) || row.status !== deriveSubscriberStatus(facts);
}

// П18. A repeat finds nothing to fix, so a retry is free
export async function reconcileRollups(db: DbOrTx): Promise<{ checked: number; fixed: number }> {
  let checked = 0;
  let fixed = 0;
  let afterId: string | null = null;
  for (;;) {
    const page: RollupRow[] = await readRollupPage(db, afterId, PAGE_SIZE);
    const pageFacts = await readObjectFacts(
      db,
      page.map((row) => row.id),
    );
    for (const row of page) {
      const facts = pageFacts.get(row.id);
      if (!facts || !isOutdated(row, facts)) continue;
      await fixRollup(db, row, facts);
      fixed += 1;
    }
    checked += page.length;
    const last = page.at(-1);
    if (!last || page.length < PAGE_SIZE) return { checked, fixed };
    afterId = last.id;
  }
}

export const SUBSCRIBERS_ROLLUP_JOB: JobDefinition = {
  name: "subscribers.rollup-reconcile",
  title: "Звірка статусів клієнтів і лічильників об'єктів",
  description:
    "Перераховує статус клієнта й кількість його об'єктів. Запустіть вручну, якщо статус чи лічильник у списку не збігається з об'єктами.",
  cron: "30 2 * * *",
  scheduleLabel: "Щоночі о 02:30",
  maxSilenceMs: MAX_SILENCE_MS,
  canRunByHand: true,
  run: async ({ db }) => ({ summary: await reconcileRollups(db) }),
};
