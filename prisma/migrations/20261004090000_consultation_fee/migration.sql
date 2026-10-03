-- The fee agreed when the patient booked; invoices use it instead of the doctor's current fee.
ALTER TABLE "Consultation" ADD COLUMN "feeInr" INTEGER;
