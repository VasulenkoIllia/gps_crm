-- D93, О2 п. 17: files of an object live in "files" as those of a contract, under owner_type 'object'. A file taken off
-- an object stays on the disk and in this row, which only says when and by whom. Additive: two nullable columns with no
-- default, so no row is rewritten and the lock is a moment; the old image never reads them and works on as before.
-- No FK on removed_by, as on uploaded_by: a row of a file outlives what it points to in the journal sense.
-- AlterTable
ALTER TABLE "files" ADD COLUMN     "removed_at" TIMESTAMPTZ,
ADD COLUMN     "removed_by" UUID;
