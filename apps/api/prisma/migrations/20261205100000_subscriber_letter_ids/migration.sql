-- К13 of D94 (03-data-model.md §3.2). The ID of a client may be Latin letters alone, from 2 to 20: an old client of the
-- client's table has the name of its company for one. The form «up to three letters, then a number» stays. An ID of
-- letters alone has no number, so it sorts as the number 0, the same as subscriberCodeSortKey in packages/shared.
-- Both checks only widen and hold for every row there, so they come back NOT VALID: the lock of the table is a moment,
-- and the next migration reads the rows under a lock that lets the app work.
ALTER TABLE "subscribers" DROP CONSTRAINT "subscribers_code_format";
ALTER TABLE "subscribers" ADD CONSTRAINT "subscribers_code_format"
  CHECK ("code" ~ '^([A-Z]{0,3}[1-9][0-9]{3,14}|[A-Z]{2,20})$') NOT VALID;

ALTER TABLE "subscribers" DROP CONSTRAINT "subscribers_code_sort_rule";
ALTER TABLE "subscribers" ADD CONSTRAINT "subscribers_code_sort_rule" CHECK (
  "code_sort" = regexp_replace("code", '[0-9]+$', '') || lpad(coalesce(substring("code" from '[0-9]+$'), ''), 15, '0')
) NOT VALID;
