-- Columns present on local DEV (schema / db push) but missing from Neon migration history.

-- PlatformUser
ALTER TABLE "PlatformUser" ADD COLUMN IF NOT EXISTS "availability" TEXT NOT NULL DEFAULT 'ONLINE';
ALTER TABLE "PlatformUser" ADD COLUMN IF NOT EXISTS "notifPrefs" JSONB;

-- PlatformDoctor
ALTER TABLE "PlatformDoctor" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;

-- PlatformTip (billing / gateway fields)
ALTER TABLE "PlatformTip" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PAID';
ALTER TABLE "PlatformTip" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'INR';
ALTER TABLE "PlatformTip" ADD COLUMN IF NOT EXISTS "gatewayOrderId" TEXT;
ALTER TABLE "PlatformTip" ADD COLUMN IF NOT EXISTS "gatewayPaymentId" TEXT;

-- Consultation
ALTER TABLE "Consultation" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "Consultation" ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMP(3);
ALTER TABLE "Consultation" ADD COLUMN IF NOT EXISTS "durationMin" INTEGER NOT NULL DEFAULT 30;
