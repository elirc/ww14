-- Additive upgrade. Existing duplicate enrollmentId values must be reviewed before applying.
-- This intentionally fails instead of deleting historical certification records.
CREATE UNIQUE INDEX "Certification_enrollmentId_key" ON "Certification"("enrollmentId");
