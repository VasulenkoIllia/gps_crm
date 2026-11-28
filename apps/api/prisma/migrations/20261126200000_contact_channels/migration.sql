-- D93, К10 (owner, 26.11.2026): a contact gets its notices by several channels at once, each with its own identifier
-- (telegram_chat_id, viber_chat_id, email stay as they are). The one channel a contact had becomes a list of one, a
-- contact without one (after the transfer of data, D36) an empty list. The column is rewritten under the lock of
-- `contacts`: staging has demo data only and production has no data yet. The old image reads `channel`, so a rollback
-- of the code needs the reverse of this first (docs/deployment.md), and a contact keeps then only its first channel.
-- On the seed of 1M clients (1.5M contacts) the rewrite holds the table 9.5 s, so a filled table stops here and needs a
-- plan of steps, as subscribers in 20261126120000_subscriber_text_ids.
DO $$
BEGIN
  IF (SELECT count(*) FROM "contacts") > 100000 THEN
    RAISE EXCEPTION 'contacts is filled: this migration would hold the table for seconds, it needs a plan of steps (docs/deployment.md)';
  END IF;
END $$;

ALTER TABLE "contacts" ALTER COLUMN "channel" TYPE "contact_channel"[]
  USING (CASE WHEN "channel" IS NULL THEN ARRAY[]::"contact_channel"[] ELSE ARRAY["channel"] END);
ALTER TABLE "contacts" RENAME COLUMN "channel" TO "channels";
ALTER TABLE "contacts" ALTER COLUMN "channels" SET DEFAULT ARRAY[]::"contact_channel"[];
ALTER TABLE "contacts" ALTER COLUMN "channels" SET NOT NULL;
