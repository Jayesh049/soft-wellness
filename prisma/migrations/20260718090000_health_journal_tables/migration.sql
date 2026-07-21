-- CreateTable: My Health Journal (report results page)
CREATE TABLE IF NOT EXISTS "JournalEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "analyzedAt" TIMESTAMP(3) NOT NULL,
    "filename" TEXT,
    "needsCare" INTEGER NOT NULL DEFAULT 0,
    "markers" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "JournalNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "markerKey" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "JournalReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "timeOfDay" TEXT,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JournalEntry_userId_analyzedAt_idx" ON "JournalEntry"("userId", "analyzedAt");
CREATE INDEX IF NOT EXISTS "JournalNote_userId_createdAt_idx" ON "JournalNote"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "JournalReminder_userId_createdAt_idx" ON "JournalReminder"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalNote" ADD CONSTRAINT "JournalNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JournalReminder" ADD CONSTRAINT "JournalReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
