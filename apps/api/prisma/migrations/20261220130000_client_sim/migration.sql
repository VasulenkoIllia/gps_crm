-- О6 of D96 (03-data-model.md §3.3, objects.md П30). A SIM of the client's own stays out of the register and the stock of
-- SIMs: the object keeps that it has one and, at most, its number. No ICCID, operator or plan, so stage 2 counts no cost
-- of a SIM for it. The columns are new and empty, and a constant default changes no row. The check comes NOT VALID, and
-- the next migration reads the rows under a lock that lets the app work. The two indexes are plain CREATE INDEX, each a
-- pass over objects under the lock this migration holds to its end: a moment on staging (a few dozen objects), and
-- production has no data yet. Once it has, an index goes CONCURRENTLY in a migration of its own (06-quality.md §6.3).
-- The way back: drop the three columns (the indexes and the check go with them), docs/deployment.md.

-- AlterTable
ALTER TABLE "objects" ADD COLUMN "has_client_sim" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "client_sim_msisdn" TEXT,
ADD COLUMN "client_sim_msisdn_rev" TEXT;

-- A number only with a SIM of the client, in the format of phoneSchema in packages/shared, and its digits backwards for a
-- search by the last ones, as sims.msisdn_rev. The number is named NOT NULL in the second branch: a regular expression
-- on NULL is NULL, and a check lets NULL through.
ALTER TABLE "objects" ADD CONSTRAINT "objects_client_sim_msisdn" CHECK (
  ("client_sim_msisdn" IS NULL AND "client_sim_msisdn_rev" IS NULL)
  OR ("has_client_sim" AND "client_sim_msisdn" IS NOT NULL AND "client_sim_msisdn" ~ '^\+380\d{9}$'
      AND "client_sim_msisdn_rev" IS NOT NULL)
) NOT VALID;

-- CreateIndex
CREATE UNIQUE INDEX "objects_client_sim_msisdn_key" ON "objects"("client_sim_msisdn");

-- An archived object lets its SIM go (D71), so a number stands on a live object only
CREATE INDEX "objects_client_sim_msisdn_rev_idx" ON "objects"("client_sim_msisdn_rev" text_pattern_ops) WHERE "client_sim_msisdn_rev" IS NOT NULL;
