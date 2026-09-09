-- Ops Health Watchdog tables
CREATE TABLE IF NOT EXISTS "OpsServiceEvent" (
    "id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "detail" JSONB,
    "runtime" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpsServiceEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "OpsServiceEvent_createdAt_idx" ON "OpsServiceEvent"("createdAt");
CREATE INDEX IF NOT EXISTS "OpsServiceEvent_service_createdAt_idx" ON "OpsServiceEvent"("service", "createdAt");

CREATE TABLE IF NOT EXISTS "OpsServiceSnapshot" (
    "service" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "lastOkAt" TIMESTAMP(3),
    "lastFailAt" TIMESTAMP(3),
    "failStreak" INTEGER NOT NULL DEFAULT 0,
    "restartCountWindow" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpsServiceSnapshot_pkey" PRIMARY KEY ("service")
);
