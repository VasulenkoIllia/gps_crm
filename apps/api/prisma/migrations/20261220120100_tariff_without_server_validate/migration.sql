-- Д6 of D96: a migration of its own, so the read of the rows of objects runs in a transaction of its own under SHARE
-- UPDATE EXCLUSIVE, which lets the app read and write objects meanwhile (the foreign keys came in the one before).
ALTER TABLE "objects" VALIDATE CONSTRAINT "objects_tariff_id_program_id_fkey";
ALTER TABLE "objects" VALIDATE CONSTRAINT "objects_server_id_program_id_fkey";
