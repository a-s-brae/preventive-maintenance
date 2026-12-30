-- The equipment's main photo: one of the files attached to it.
ALTER TABLE "Asset" ADD COLUMN "photoId" TEXT;
CREATE UNIQUE INDEX "Asset_photoId_key" ON "Asset"("photoId");
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "Attachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
