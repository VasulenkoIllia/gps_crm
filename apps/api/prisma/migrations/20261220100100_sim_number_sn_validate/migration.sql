-- О4 of D96: a migration of its own, so the read of every SIM runs in a transaction of its own under SHARE UPDATE
-- EXCLUSIVE, which lets the app read and write the SIMs meanwhile (the check came back in the one before).
ALTER TABLE "sims" VALIDATE CONSTRAINT "sims_iccid_format";
