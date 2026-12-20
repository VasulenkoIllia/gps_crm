-- О4 of D96 (03-data-model.md §3.3). The number of a SIM is its ICCID of 19-20 digits or, where the client's register
-- has no ICCID, the serial number of 12-13 digits (SN), the same as iccidSchema in packages/shared. The check only
-- widens and holds for every row there, so it comes back NOT VALID: the lock of the table is a moment, and the next
-- migration reads the rows under a lock that lets the app work.
ALTER TABLE "sims" DROP CONSTRAINT "sims_iccid_format";
ALTER TABLE "sims" ADD CONSTRAINT "sims_iccid_format" CHECK ("iccid" ~ '^(\d{12,13}|\d{19,20})$') NOT VALID;
