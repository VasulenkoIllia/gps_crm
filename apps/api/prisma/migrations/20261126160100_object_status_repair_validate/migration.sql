-- D93, О3: a migration of its own, so the read of every client runs in a transaction of its own under SHARE UPDATE
-- EXCLUSIVE, which lets the app read and write the clients meanwhile (the column and the check came in the one before).
ALTER TABLE "subscribers" VALIDATE CONSTRAINT "subscribers_objects_repair_count";
