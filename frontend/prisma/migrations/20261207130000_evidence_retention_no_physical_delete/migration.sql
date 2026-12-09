-- DropForeignKey
ALTER TABLE "ClaimDispute" DROP CONSTRAINT "ClaimDispute_depositRequestId_fkey";

-- DropForeignKey
ALTER TABLE "DepositHold" DROP CONSTRAINT "DepositHold_depositRequestId_fkey";

-- DropForeignKey
ALTER TABLE "EscrowRecord" DROP CONSTRAINT "EscrowRecord_depositRequestId_fkey";

-- DropForeignKey
ALTER TABLE "EvidenceFile" DROP CONSTRAINT "EvidenceFile_depositRequestId_fkey";

-- AlterTable
ALTER TABLE "EvidenceFile" ADD COLUMN     "verificationFailedAt" TIMESTAMP(3),
ADD COLUMN     "verificationFailureReason" TEXT;

-- AddForeignKey
ALTER TABLE "EscrowRecord" ADD CONSTRAINT "EscrowRecord_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceFile" ADD CONSTRAINT "EvidenceFile_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimDispute" ADD CONSTRAINT "ClaimDispute_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositHold" ADD CONSTRAINT "DepositHold_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Deposit, escrow, claim, hold and evidence rows are legal records: no physical
-- delete, ever. Failed evidence uploads are marked (verificationFailedAt), not
-- removed. Personal data is erased by anonymizing Customer rows, not by deleting
-- these tables.
CREATE OR REPLACE FUNCTION "prevent_physical_delete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are retained records and cannot be deleted', TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "DepositRequest_no_delete" BEFORE DELETE ON "DepositRequest"
  FOR EACH ROW EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "DepositRequest_no_truncate" BEFORE TRUNCATE ON "DepositRequest"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "EscrowRecord_no_delete" BEFORE DELETE ON "EscrowRecord"
  FOR EACH ROW EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "EscrowRecord_no_truncate" BEFORE TRUNCATE ON "EscrowRecord"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "ClaimDispute_no_delete" BEFORE DELETE ON "ClaimDispute"
  FOR EACH ROW EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "ClaimDispute_no_truncate" BEFORE TRUNCATE ON "ClaimDispute"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "DepositHold_no_delete" BEFORE DELETE ON "DepositHold"
  FOR EACH ROW EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "DepositHold_no_truncate" BEFORE TRUNCATE ON "DepositHold"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "EvidenceFile_no_delete" BEFORE DELETE ON "EvidenceFile"
  FOR EACH ROW EXECUTE FUNCTION "prevent_physical_delete"();
CREATE TRIGGER "EvidenceFile_no_truncate" BEFORE TRUNCATE ON "EvidenceFile"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_physical_delete"();

-- Evidence integrity: what was hashed and stored never changes, and a
-- verification outcome (verified or failed) is written once.
CREATE OR REPLACE FUNCTION "evidence_file_integrity"() RETURNS trigger AS $$
BEGIN
  IF NEW."depositRequestId" IS DISTINCT FROM OLD."depositRequestId"
     OR NEW."uploaderId" IS DISTINCT FROM OLD."uploaderId"
     OR NEW."uploaderRole" IS DISTINCT FROM OLD."uploaderRole"
     OR NEW."stage" IS DISTINCT FROM OLD."stage"
     OR NEW."storageKey" IS DISTINCT FROM OLD."storageKey"
     OR NEW."mimeType" IS DISTINCT FROM OLD."mimeType"
     OR NEW."sizeBytes" IS DISTINCT FROM OLD."sizeBytes"
     OR NEW."sha256Hash" IS DISTINCT FROM OLD."sha256Hash"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
     OR (OLD."verifiedAt" IS NOT NULL AND NEW."verifiedAt" IS DISTINCT FROM OLD."verifiedAt")
     OR (OLD."verificationFailedAt" IS NOT NULL AND (
           NEW."verificationFailedAt" IS DISTINCT FROM OLD."verificationFailedAt"
           OR NEW."verificationFailureReason" IS DISTINCT FROM OLD."verificationFailureReason"))
     OR (NEW."verifiedAt" IS NOT NULL AND NEW."verificationFailedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'EvidenceFile % integrity fields are immutable', OLD."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "EvidenceFile_integrity" BEFORE UPDATE ON "EvidenceFile"
  FOR EACH ROW EXECUTE FUNCTION "evidence_file_integrity"();
