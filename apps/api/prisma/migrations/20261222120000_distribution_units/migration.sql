-- The number a day's row gives or damages on work counted in units (tree planting gives saplings
-- by number); empty on every other project, whose rows move one package.
ALTER TABLE "distributions" ADD COLUMN "units" INTEGER;
ALTER TABLE "distributions" ADD CONSTRAINT "distributions_units_check" CHECK ("units" IS NULL OR "units" > 0);
