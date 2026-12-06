CREATE TABLE IF NOT EXISTS "Candidates" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Candidates" PRIMARY KEY AUTOINCREMENT,
    "PlexRatingKey" TEXT NOT NULL,
    "LibrarySectionId" TEXT NOT NULL,
    "LibraryTitle" TEXT NOT NULL,
    "MediaType" TEXT NOT NULL,
    "Title" TEXT NOT NULL,
    "Year" INTEGER NULL,
    "FilePath" TEXT NOT NULL,
    "MappedLocalPath" TEXT NOT NULL,
    "FileSizeBytes" INTEGER NOT NULL,
    "AddedAt" TEXT NOT NULL,
    "LastViewedAt" TEXT NULL,
    "ViewCount" INTEGER NOT NULL,
    "DaysSinceTouched" INTEGER NOT NULL,
    "Status" TEXT NOT NULL,
    "ThumbPath" TEXT NOT NULL,
    "DetectedAt" TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS "DeletionLogs" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_DeletionLogs" PRIMARY KEY AUTOINCREMENT,
    "PlexRatingKey" TEXT NOT NULL,
    "Title" TEXT NOT NULL,
    "MediaType" TEXT NOT NULL,
    "FilePath" TEXT NOT NULL,
    "FileSizeBytes" INTEGER NOT NULL,
    "WasDryRun" INTEGER NOT NULL,
    "Succeeded" INTEGER NOT NULL,
    "ErrorMessage" TEXT NULL,
    "ExecutedAt" TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS "Settings" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Settings" PRIMARY KEY AUTOINCREMENT,
    "PlexUrl" TEXT NOT NULL,
    "PlexToken" TEXT NOT NULL,
    "InactivityDays" INTEGER NOT NULL,
    "ScanIntervalDays" INTEGER NOT NULL,
    "DryRun" INTEGER NOT NULL,
    "AutoDeleteOnScan" INTEGER NOT NULL,
    "DeleteEmptyFolders" INTEGER NOT NULL,
    "DiscordWebhookUrl" TEXT NOT NULL,
    "AppPublicUrl" TEXT NOT NULL,
    "PathMappingsJson" TEXT NOT NULL,
    "ExcludedLibrariesJson" TEXT NOT NULL,
    "UpdateChannel" TEXT NOT NULL,
    "LastScanAt" TEXT NULL,
    "NextScanAt" TEXT NULL
);
CREATE TABLE IF NOT EXISTS "Whitelist" (
    "Id" INTEGER NOT NULL CONSTRAINT "PK_Whitelist" PRIMARY KEY AUTOINCREMENT,
    "PlexRatingKey" TEXT NOT NULL,
    "Title" TEXT NOT NULL,
    "MediaType" TEXT NOT NULL,
    "Reason" TEXT NOT NULL,
    "CreatedAt" TEXT NOT NULL
);
CREATE INDEX "IX_Candidates_PlexRatingKey" ON "Candidates" ("PlexRatingKey");
CREATE INDEX "IX_Candidates_Status" ON "Candidates" ("Status");
CREATE INDEX "IX_DeletionLogs_ExecutedAt" ON "DeletionLogs" ("ExecutedAt");
CREATE UNIQUE INDEX "IX_Whitelist_PlexRatingKey" ON "Whitelist" ("PlexRatingKey");
