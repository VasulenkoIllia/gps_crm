-- D93, К1 (owner, 26.11.2026): a search finds a client by any part of its ID, `code LIKE '%part%'`, as a name by any part
-- of it. Two partial indexes, as for the names (D84): the live clients and the archive, each search reads one of them.
-- A plain CREATE INDEX holds writes to the table while it builds: staging has demo data only and production has no data
-- yet (D84). Once the table is full an index goes CONCURRENTLY, one migration each (06-quality.md §6.3).
CREATE INDEX "subscribers_code_trgm_idx" ON "subscribers" USING gin ("code" gin_trgm_ops) WHERE "archived_at" IS NULL;

CREATE INDEX "subscribers_archived_code_trgm_idx" ON "subscribers" USING gin ("code" gin_trgm_ops) WHERE "archived_at" IS NOT NULL;
