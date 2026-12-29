-- The status removed equipment had, so putting it back doesn't start paused PMs.
ALTER TABLE "Asset" ADD COLUMN "removedFrom" "AssetStatus";

-- Equipment retired before this could still be marked down: end that when it was
-- last saved, the best guess at when it went.
UPDATE "Downtime" d
SET "endedAt" = GREATEST(d."startedAt", a."updatedAt"), "openForAssetId" = NULL
FROM "Asset" a
WHERE a."id" = d."assetId" AND a."status" = 'RETIRED' AND d."endedAt" IS NULL;
