-- Soft Wellness billing invoices + reminders + consultation scheduledAt
ALTER TABLE "Consultation" ADD COLUMN IF NOT EXISTS "scheduledAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "PlatformInvoice" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" TEXT NOT NULL DEFAULT 'DUE',
    "stripeSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "consultationId" TEXT,
    "tipId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformInvoice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PlatformReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "read" BOOLEAN NOT NULL DEFAULT false,
    "dismissed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformReminder_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PlatformInvoice_patientId_createdAt_idx" ON "PlatformInvoice"("patientId", "createdAt");
CREATE INDEX IF NOT EXISTS "PlatformInvoice_status_idx" ON "PlatformInvoice"("status");
CREATE INDEX IF NOT EXISTS "PlatformInvoice_stripeSessionId_idx" ON "PlatformInvoice"("stripeSessionId");
CREATE INDEX IF NOT EXISTS "PlatformReminder_userId_read_idx" ON "PlatformReminder"("userId", "read");
CREATE INDEX IF NOT EXISTS "PlatformReminder_userId_dueAt_idx" ON "PlatformReminder"("userId", "dueAt");

DO $$ BEGIN
  ALTER TABLE "PlatformInvoice" ADD CONSTRAINT "PlatformInvoice_patientId_fkey"
    FOREIGN KEY ("patientId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PlatformInvoice" ADD CONSTRAINT "PlatformInvoice_consultationId_fkey"
    FOREIGN KEY ("consultationId") REFERENCES "Consultation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PlatformInvoice" ADD CONSTRAINT "PlatformInvoice_tipId_fkey"
    FOREIGN KEY ("tipId") REFERENCES "PlatformTip"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PlatformReminder" ADD CONSTRAINT "PlatformReminder_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
