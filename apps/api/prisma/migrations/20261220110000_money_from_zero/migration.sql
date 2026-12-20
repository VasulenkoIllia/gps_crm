-- Д1 of D96 (03-data-model.md §3.3). A sum of a reference may be 0: a free program costs nothing for its server, and a
-- free tariff asks nothing of the client. The upper bound is the same as MONEY_MAX_KOP in packages/shared. The checks
-- only widen and hold for every row there, so they come back NOT VALID: the lock of each table is a moment, and the
-- next migration reads the rows under a lock that lets the app work.
ALTER TABLE "tariffs" DROP CONSTRAINT "tariffs_price_kop_range";
ALTER TABLE "tariffs" ADD CONSTRAINT "tariffs_price_kop_range" CHECK ("price_kop" BETWEEN 0 AND 10000000000) NOT VALID;
ALTER TABLE "addon_prices" DROP CONSTRAINT "addon_prices_price_kop_range";
ALTER TABLE "addon_prices" ADD CONSTRAINT "addon_prices_price_kop_range" CHECK ("price_kop" BETWEEN 0 AND 10000000000) NOT VALID;
ALTER TABLE "cost_prices" DROP CONSTRAINT "cost_prices_cost_kop_range";
ALTER TABLE "cost_prices" ADD CONSTRAINT "cost_prices_cost_kop_range" CHECK ("cost_kop" BETWEEN 0 AND 10000000000) NOT VALID;
