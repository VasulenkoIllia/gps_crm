-- payers.md П8, К10 of D93: IBAN asks for nothing more, the details go to the contacts that get the notices of payment.
-- The same rule as paymentProblems in packages/shared. Looser than the one it replaces, so every row passes the check.
-- The ADD reads the rows of payers under the lock of the table: staging has few, production none yet.
-- Not in schema.prisma; the name stays, already registered in schema-invariants.int.test.ts, and payers.int.test.ts
-- writes an IBAN payer with no contact past the service.

ALTER TABLE "payers" DROP CONSTRAINT "payers_method_fields";
ALTER TABLE "payers" ADD CONSTRAINT "payers_method_fields" CHECK (CASE "payment_method"
  WHEN 'invoice' THEN "legal_name" IS NOT NULL AND "tax_id" IS NOT NULL
  WHEN 'vchasno' THEN "legal_name" IS NOT NULL AND "tax_id" IS NOT NULL AND "vchasno_email" IS NOT NULL
  WHEN 'iban' THEN TRUE
END);
