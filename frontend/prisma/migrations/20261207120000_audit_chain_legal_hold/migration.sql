-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "chainHash" TEXT,
ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "prevHash" TEXT,
ADD COLUMN     "sealedAt" TIMESTAMP(3),
ADD COLUMN     "sequence" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_sequence_key" ON "AuditEvent"("sequence");

-- CreateIndex
CREATE INDEX "AuditEvent_sealedAt_createdAt_idx" ON "AuditEvent"("sealedAt", "createdAt");

-- Audit rows are append-only: deleting a deposit or user must not cascade into
-- the audit trail or rewrite actorId.
ALTER TABLE "AuditEvent" DROP CONSTRAINT "AuditEvent_depositRequestId_fkey";
ALTER TABLE "AuditEvent" DROP CONSTRAINT "AuditEvent_actorId_fkey";

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only guard. The only UPDATE allowed is the one-time seal written by
-- server/compliance/audit-chain.ts: content columns unchanged and the row not
-- sealed before. Every DELETE is rejected.
CREATE OR REPLACE FUNCTION "audit_event_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'AuditEvent is append-only and cannot be truncated'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'AuditEvent % is append-only and cannot be deleted', OLD."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  IF OLD."sealedAt" IS NOT NULL
     OR NEW."sealedAt" IS NULL
     OR NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."depositRequestId" IS DISTINCT FROM OLD."depositRequestId"
     OR NEW."actorId" IS DISTINCT FROM OLD."actorId"
     OR NEW."actorRole" IS DISTINCT FROM OLD."actorRole"
     OR NEW."eventType" IS DISTINCT FROM OLD."eventType"
     OR NEW."fromStatus" IS DISTINCT FROM OLD."fromStatus"
     OR NEW."toStatus" IS DISTINCT FROM OLD."toStatus"
     OR NEW."metadata"::jsonb IS DISTINCT FROM OLD."metadata"::jsonb
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'AuditEvent % is append-only; only the one-time seal may be written', OLD."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditEvent_append_only"
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION "audit_event_append_only"();

CREATE TRIGGER "AuditEvent_no_truncate"
  BEFORE TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_event_append_only"();

-- Legal hold, enforced below the application: a Customer under legal hold can
-- be neither deleted nor erased/anonymized (erasedAt set, identity columns cleared).
CREATE OR REPLACE FUNCTION "customer_legal_hold_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."legalHold" THEN
      RAISE EXCEPTION 'Customer % is under legal hold and cannot be deleted', OLD."id"
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."legalHold" AND (
       (OLD."erasedAt" IS NULL AND NEW."erasedAt" IS NOT NULL)
       OR (OLD."documentIdCiphertext" IS NOT NULL AND NEW."documentIdCiphertext" IS NULL)
       OR (OLD."email" IS NOT NULL AND NEW."email" IS NULL)
     ) THEN
    RAISE EXCEPTION 'Customer % is under legal hold and cannot be erased', OLD."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Customer_legal_hold_guard"
  BEFORE UPDATE OR DELETE ON "Customer"
  FOR EACH ROW EXECUTE FUNCTION "customer_legal_hold_guard"();
