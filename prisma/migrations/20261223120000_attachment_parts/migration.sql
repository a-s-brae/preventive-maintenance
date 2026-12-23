-- Files are stored in pieces, so big manuals fit through the host's request limit.
-- Existing files become a single piece (part 0).
ALTER TABLE "AttachmentData" ADD COLUMN "part" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AttachmentData" DROP CONSTRAINT "AttachmentData_pkey",
ADD CONSTRAINT "AttachmentData_pkey" PRIMARY KEY ("attachmentId", "part");
