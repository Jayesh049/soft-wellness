-- Phase 3b: cookie sessions with rotating refresh tokens, token versioning,
-- and 2FA hardening (pending enrolment secret, replay protection).
ALTER TABLE "PlatformUser" ADD COLUMN "totpPendingSecret" TEXT;
ALTER TABLE "PlatformUser" ADD COLUMN "totpLastStep" INTEGER;
ALTER TABLE "PlatformUser" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "PlatformSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "tokenVersion" INTEGER NOT NULL,
    "authTime" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "replacedById" TEXT,
    "userAgent" TEXT,
    CONSTRAINT "PlatformSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformSession_tokenHash_key" ON "PlatformSession"("tokenHash");
CREATE INDEX "PlatformSession_userId_idx" ON "PlatformSession"("userId");
CREATE INDEX "PlatformSession_familyId_idx" ON "PlatformSession"("familyId");

ALTER TABLE "PlatformSession"
  ADD CONSTRAINT "PlatformSession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
