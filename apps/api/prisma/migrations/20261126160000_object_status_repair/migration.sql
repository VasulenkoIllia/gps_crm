-- D93, О3: an object whose tracker is being fixed. Stage 2 charges nothing for its days (08-billing-foundation.md).
-- The label goes before 'disconnected', as the code lists the statuses. ADD VALUE may run inside the transaction of the
-- migration (PostgreSQL 12+) as long as nothing in it uses the new label, and nothing here does. The text cast of the
-- type (20261103090000_enum_filter_casts, D86) reads the new label through enum_in as it is, no change needed.
-- AlterEnum
ALTER TYPE "object_status" ADD VALUE 'repair' BEFORE 'disconnected';

-- The objects of a client under repair, kept with the other counts in the same transaction (subscribers.md П18).
-- Additive: a constant default fills the rows without a rewrite, so the lock of the table is a moment. The check comes
-- NOT VALID, so it reads no row under that lock; it binds every write from now on, and the next migration validates
-- the rows, which all hold the default 0, under a lock that lets reads and writes go on.
-- The old image never reads the column and writes the other counts as before.
-- AlterTable
ALTER TABLE "subscribers" ADD COLUMN     "objects_repair" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "subscribers" ADD CONSTRAINT "subscribers_objects_repair_count" CHECK ("objects_repair" >= 0) NOT VALID;
