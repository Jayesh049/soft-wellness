-- When the current request on a consultation was made. The same row is reused when a
-- patient books again after a closed or declined visit, so invoices created at or after
-- this time belong to the current request and older ones to an earlier visit.
ALTER TABLE "Consultation" ADD COLUMN "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Existing rows: the request began when the consultation was opened, or, for a request
-- that was opened again after a closed visit, when that visit was closed.
UPDATE "Consultation" SET "requestedAt" = "startedAt";
UPDATE "Consultation" SET "requestedAt" = "closedAt"
WHERE "closedAt" IS NOT NULL AND "status" IN ('REQUESTED', 'REJECTED');

-- Only a patient could book again after a closed visit, so a request opened that way
-- is the patient's (the old booking code left requestedById as it was).
UPDATE "Consultation" AS c
SET "requestedById" = CASE WHEN u1."role" = 'PATIENT' THEN c."user1Id" ELSE c."user2Id" END
FROM "PlatformUser" AS u1
WHERE u1."id" = c."user1Id" AND c."status" = 'REQUESTED' AND c."closedAt" IS NOT NULL;

-- A request still waiting keeps the fee it was booked at: the amount of the invoice the
-- old booking code made for it (it is voided below and created again if the doctor accepts).
UPDATE "Consultation" AS c
SET "feeInr" = i."amount"
FROM "PlatformInvoice" AS i
WHERE i."consultationId" = c."id"
  AND c."feeInr" IS NULL
  AND c."status" = 'REQUESTED'
  AND i."type" = 'CONSULTATION'
  AND i."status" IN ('DUE', 'OVERDUE')
  AND i."createdAt" >= c."requestedAt";

-- One-time fix for invoices the old code made that are not owed now that only a visit the
-- patient asked for and the doctor accepted is billed: the invoice of a request that is
-- still waiting or was declined, and any invoice for a consultation a doctor opened.
-- An earlier visit's invoice on a reopened consultation is older than "requestedAt" and stays.
UPDATE "PlatformInvoice" AS i
SET "status" = 'VOID', "updatedAt" = CURRENT_TIMESTAMP
FROM "Consultation" AS c
WHERE i."consultationId" = c."id"
  AND i."type" = 'CONSULTATION'
  AND i."status" IN ('DUE', 'OVERDUE')
  AND (
    (c."status" IN ('REQUESTED', 'REJECTED') AND i."createdAt" >= c."requestedAt")
    OR (c."requestedById" IS NOT NULL AND c."requestedById" <> i."patientId")
  );
