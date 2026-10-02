-- Saved answers get an owner so they can be listed and deleted only by the
-- signed-in person who created them. Existing rows keep a NULL owner and are
-- no longer returned to anyone.
ALTER TABLE "Answer" ADD COLUMN "userId" TEXT;

CREATE INDEX "Answer_userId_createdAt_idx" ON "Answer"("userId", "createdAt");

ALTER TABLE "Answer"
  ADD CONSTRAINT "Answer_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "PlatformUser"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
