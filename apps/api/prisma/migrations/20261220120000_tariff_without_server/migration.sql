-- Д6 of D96 (03-data-model.md §3.3, references.md П8). A tariff belongs to its program alone, and the server is the
-- object's own: one tariff of Unitrack holds whatever server an object stands on. objects.server_id keeps the value it
-- read off the tariff, and from now on the object's foreign keys hold the tariff and the server to its program each.
-- Plain statements in one transaction: tariffs is a short list, and objects only trades its foreign keys. The new ones
-- come NOT VALID, so the lock of objects is a moment, and the next migration reads its rows under a lock that lets the
-- app work. The server column of tariffs goes for good: the way back is the dump taken before the deploy
-- (docs/deployment.md).

ALTER TABLE "objects" DROP CONSTRAINT "objects_tariff_id_server_id_program_id_fkey";
ALTER TABLE "objects" DROP CONSTRAINT "objects_server_id_fkey";
ALTER TABLE "objects" ADD CONSTRAINT "objects_tariff_id_program_id_fkey" FOREIGN KEY ("tariff_id", "program_id") REFERENCES "tariffs"("id", "program_id") ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;
ALTER TABLE "objects" ADD CONSTRAINT "objects_server_id_program_id_fkey" FOREIGN KEY ("server_id", "program_id") REFERENCES "monitoring_servers"("id", "program_id") ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;

-- One name and period on two servers of a program was two tariffs, and stays two: every one after the first (by id, so
-- by the time it was made) takes the name of its server in brackets. name_norm follows the rule of normalizeName in
-- packages/shared, which keeps both parts as they were normalized.
UPDATE "tariffs" t
SET "name" = t."name" || ' (' || s."name" || ')',
    "name_norm" = t."name_norm" || ' (' || s."name_norm" || ')',
    "version" = t."version" + 1,
    "updated_at" = now()
FROM "monitoring_servers" s
WHERE s."id" = t."server_id"
  AND EXISTS (
    SELECT 1 FROM "tariffs" d
    WHERE d."program_id" = t."program_id" AND d."name_norm" = t."name_norm"
      AND d."billing_model" = t."billing_model" AND d."id" < t."id"
  );

-- DropIndex
DROP INDEX "tariffs_server_id_name_norm_billing_model_key";
DROP INDEX "tariffs_id_server_id_program_id_key";
DROP INDEX "tariffs_program_id_server_id_name_norm_billing_model_id_idx";

-- AlterTable
ALTER TABLE "tariffs" DROP CONSTRAINT "tariffs_server_id_program_id_fkey";
ALTER TABLE "tariffs" DROP COLUMN "server_id";

-- CreateIndex
CREATE UNIQUE INDEX "tariffs_program_id_name_norm_billing_model_key" ON "tariffs"("program_id", "name_norm", "billing_model");
