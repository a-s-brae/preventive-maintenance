-- When and why equipment was removed (status RETIRED).
ALTER TABLE "Asset" ADD COLUMN "removedAt" TIMESTAMP(3), ADD COLUMN "removedReason" TEXT;
