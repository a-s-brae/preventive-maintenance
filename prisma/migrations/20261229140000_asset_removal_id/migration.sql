-- Same value on everything removed in one go, so it can be put back together.
ALTER TABLE "Asset" ADD COLUMN "removalId" TEXT;
