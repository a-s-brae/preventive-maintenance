-- The tag equipment had before the app gave it one. Unique, so the same file imported twice at once can't add its machines twice.
ALTER TABLE "Asset" ADD COLUMN "oldTag" TEXT;
CREATE UNIQUE INDEX "Asset_oldTag_key" ON "Asset"("oldTag");
