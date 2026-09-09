-- Stripe Customer ID for Soft Wellness billing portal
ALTER TABLE "PlatformPatient" ADD COLUMN IF NOT EXISTS "stripeCustomerId" TEXT;
