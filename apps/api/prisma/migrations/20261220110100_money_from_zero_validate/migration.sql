-- Д1 of D96: a migration of its own, so the read of the rows runs in a transaction of its own under SHARE UPDATE
-- EXCLUSIVE, which lets the app read and write the references meanwhile (the checks came back in the one before).
ALTER TABLE "tariffs" VALIDATE CONSTRAINT "tariffs_price_kop_range";
ALTER TABLE "addon_prices" VALIDATE CONSTRAINT "addon_prices_price_kop_range";
ALTER TABLE "cost_prices" VALIDATE CONSTRAINT "cost_prices_cost_kop_range";
