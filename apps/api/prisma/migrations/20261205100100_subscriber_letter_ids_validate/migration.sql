-- К13 of D94: a migration of its own, so the read of every client runs in a transaction of its own under SHARE UPDATE
-- EXCLUSIVE, which lets the app read and write the clients meanwhile (the checks came back in the one before).
ALTER TABLE "subscribers" VALIDATE CONSTRAINT "subscribers_code_format";
ALTER TABLE "subscribers" VALIDATE CONSTRAINT "subscribers_code_sort_rule";
