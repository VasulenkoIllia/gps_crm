-- К1, К2, К6 of D93 (03-data-model.md §3.2). The ID of a client is text: up to three Latin letters, then a number from
-- four digits with no zero in front (old ones 1001, F7001; new ones U10001, R1001). The old number is the ID itself now,
-- so its column goes. A series of ID belongs to a program, gives its letters to the numbers, and each pair of a program
-- and a type of client takes numbers from one series at most; a pair without one gets its ID typed by a person.
-- Plain statements in one transaction, which rewrites subscribers under the lock of the table and holds every read of
-- it until it ends: staging has the demo, production nothing yet. A filled table needs a plan of its own, so the check
-- below stops it there. The old image cannot run on this schema, and the automatic return of deploy.sh to it does not
-- help: going back is the dump taken before the deploy (docs/deployment.md).
DO $$
BEGIN
  IF (SELECT count(*) FROM "subscribers") > 100000 THEN
    RAISE EXCEPTION 'subscribers is filled: this migration would hold the table for minutes, it needs a plan of steps (docs/deployment.md)';
  END IF;
  IF EXISTS (SELECT 1 FROM "subscribers" WHERE "code" > 999999999999999) THEN
    RAISE EXCEPTION 'a client ID is longer than 15 digits: shorten it before this migration';
  END IF;
END $$;

-- Clients. The numbers there are valid as they stand: five digits and more, no zero in front.
ALTER TABLE "subscribers" DROP CONSTRAINT "subscribers_code_min";
ALTER TABLE "subscribers" ALTER COLUMN "code" SET DATA TYPE TEXT USING "code"::text;
ALTER TABLE "subscribers" ADD CONSTRAINT "subscribers_code_format" CHECK ("code" ~ '^[A-Z]{0,3}[1-9][0-9]{3,14}$');

-- The order of the list by ID: the letters, then the number by its value (F7001 before F70001). Written by the app
-- (subscriberCodeSortKey in packages/shared), and the check holds every writer to the same rule.
ALTER TABLE "subscribers" ADD COLUMN "code_sort" TEXT;
UPDATE "subscribers" SET "code_sort" = regexp_replace("code", '[0-9]+$', '') || lpad(substring("code" from '[0-9]+$'), 15, '0');
ALTER TABLE "subscribers" ALTER COLUMN "code_sort" SET NOT NULL;
ALTER TABLE "subscribers" ADD CONSTRAINT "subscribers_code_sort_rule" CHECK (
  "code_sort" = regexp_replace("code", '[0-9]+$', '') || lpad(substring("code" from '[0-9]+$'), 15, '0')
);
CREATE UNIQUE INDEX "subscribers_code_sort_key" ON "subscribers"("code_sort");

-- К6: no old number any more
DROP INDEX "subscribers_legacy_code_key";
ALTER TABLE "subscribers" DROP COLUMN "legacy_code";

-- Series. The ones there belong to no program, so they go with their types: the client sets up the series of each
-- program on the screen «Серії ID» (on staging after the deploy, docs/deployment.md).
DELETE FROM "subscriber_id_series_types";
DELETE FROM "subscriber_id_series";

ALTER TABLE "subscriber_id_series" ADD COLUMN "program_id" UUID NOT NULL;
ALTER TABLE "subscriber_id_series" ADD COLUMN "prefix" TEXT NOT NULL DEFAULT '';
ALTER TABLE "subscriber_id_series" ADD CONSTRAINT "subscriber_id_series_prefix_format" CHECK ("prefix" ~ '^[A-Z]{0,3}$');
ALTER TABLE "subscriber_id_series" DROP CONSTRAINT "subscriber_id_series_range";
ALTER TABLE "subscriber_id_series" ADD CONSTRAINT "subscriber_id_series_range" CHECK ("range_from" >= 1000 AND "range_from" <= "range_to" AND "range_to" <= 999999999999999);
-- Only numbers with the same letters can meet: U10001 and F10001 are two IDs
ALTER TABLE "subscriber_id_series" DROP CONSTRAINT "subscriber_id_series_no_overlap";
ALTER TABLE "subscriber_id_series" ADD CONSTRAINT "subscriber_id_series_no_overlap" EXCLUDE USING gist ("prefix" WITH =, int8range("range_from", "range_to", '[]') WITH &&);
CREATE INDEX "subscriber_id_series_program_id_idx" ON "subscriber_id_series"("program_id");
CREATE UNIQUE INDEX "subscriber_id_series_id_program_id_key" ON "subscriber_id_series"("id", "program_id");
ALTER TABLE "subscriber_id_series" ADD CONSTRAINT "subscriber_id_series_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "programs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A pair of a program and a type in one series at most; the program of the pair is the program of its series
ALTER TABLE "subscriber_id_series_types" DROP CONSTRAINT "subscriber_id_series_types_series_id_fkey";
ALTER TABLE "subscriber_id_series_types" DROP CONSTRAINT "subscriber_id_series_types_pkey";
DROP INDEX "subscriber_id_series_types_series_id_idx";
ALTER TABLE "subscriber_id_series_types" ADD COLUMN "program_id" UUID NOT NULL;
ALTER TABLE "subscriber_id_series_types" ADD CONSTRAINT "subscriber_id_series_types_pkey" PRIMARY KEY ("program_id", "type");
CREATE INDEX "subscriber_id_series_types_series_id_program_id_idx" ON "subscriber_id_series_types"("series_id", "program_id");
ALTER TABLE "subscriber_id_series_types" ADD CONSTRAINT "subscriber_id_series_types_series_id_program_id_fkey" FOREIGN KEY ("series_id", "program_id") REFERENCES "subscriber_id_series"("id", "program_id") ON DELETE RESTRICT ON UPDATE CASCADE;
