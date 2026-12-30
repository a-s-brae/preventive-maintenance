-- The last equipment tag number given out. It only goes up, so none is used twice.
CREATE TABLE "TagCounter" (
    "id" INTEGER NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "TagCounter_pkey" PRIMARY KEY ("id")
);
-- Starts after any number already in use, however it was typed (as tagNumber in lib/tags.ts reads it).
INSERT INTO "TagCounter" ("id", "last")
SELECT 1, COALESCE(MAX(SUBSTRING("assetTag" FROM '([0-9]{1,9})\s*$')::INTEGER), 0) FROM "Asset" WHERE "assetTag" ~* '^\s*AS[-\s]*0*[0-9]{1,9}\s*$';
