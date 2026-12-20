-- О6 of D96: a migration of its own, so the read of the rows of objects runs in a transaction of its own under SHARE
-- UPDATE EXCLUSIVE, which lets the app read and write objects meanwhile (the check came in the one before).
ALTER TABLE "objects" VALIDATE CONSTRAINT "objects_client_sim_msisdn";
