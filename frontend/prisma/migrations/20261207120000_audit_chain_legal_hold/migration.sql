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

-- Append-only guard. Inserts must leave the seal columns empty; the only
-- UPDATE allowed is the one-time seal written by
-- server/compliance/audit-chain.ts: content columns unchanged, every seal
-- column filled together, and the row not sealed before. Every DELETE is
-- rejected.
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

  -- A pre-sealed INSERT would be skipped by the sealer and accepted as a
  -- genuine chain link by verifyAuditChain, so forged links are rejected here.
  IF TG_OP = 'INSERT' THEN
    IF NEW."sequence" IS NOT NULL
       OR NEW."prevHash" IS NOT NULL
       OR NEW."contentHash" IS NOT NULL
       OR NEW."chainHash" IS NOT NULL
       OR NEW."sealedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'AuditEvent inserts must be unsealed; seal columns are written by the chain sealer'
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- An unsealed row has every seal column empty and must be sealed in a single
  -- UPDATE; a sealed row is immutable.
  IF OLD."sealedAt" IS NOT NULL
     OR OLD."sequence" IS NOT NULL
     OR OLD."prevHash" IS NOT NULL
     OR OLD."contentHash" IS NOT NULL
     OR OLD."chainHash" IS NOT NULL
     OR NEW."sealedAt" IS NULL
     OR NEW."sequence" IS NULL
     OR NEW."prevHash" IS NULL
     OR NEW."contentHash" IS NULL
     OR NEW."chainHash" IS NULL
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

CREATE TRIGGER "AuditEvent_reject_forged_seal"
  BEFORE INSERT ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION "audit_event_append_only"();

CREATE TRIGGER "AuditEvent_no_truncate"
  BEFORE TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_event_append_only"();

-- Legal hold, enforced below the application: a Customer under legal hold can
-- be neither deleted nor erased/anonymized, and its identity columns cannot be
-- replaced, so saveCustomerIdentity cannot swap the person behind a held
-- record. Releasing the hold itself and non-identity operational fields
-- (retentionUntil, legalHoldReason, legalHoldSetAt) remain allowed. Truncating
-- the table is rejected while any held row exists.
CREATE OR REPLACE FUNCTION "customer_legal_hold_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    IF EXISTS (SELECT 1 FROM "Customer" WHERE "legalHold") THEN
      RAISE EXCEPTION 'Customer rows under legal hold cannot be truncated'
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD."legalHold" THEN
      RAISE EXCEPTION 'Customer % is under legal hold and cannot be deleted', OLD."id"
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."legalHold" THEN
    IF OLD."erasedAt" IS NULL AND NEW."erasedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Customer % is under legal hold and cannot be erased', OLD."id"
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;

    -- Any replacement, not only a NULL-out, would let a held record point at a
    -- different identity. userId is included: unlinking the user is identity
    -- mutation too, so the User FK's ON DELETE SET NULL also fails while held.
    IF NEW."userId" IS DISTINCT FROM OLD."userId"
       OR NEW."email" IS DISTINCT FROM OLD."email"
       OR NEW."documentType" IS DISTINCT FROM OLD."documentType"
       OR NEW."documentIdCiphertext" IS DISTINCT FROM OLD."documentIdCiphertext"
       OR NEW."documentIdHash" IS DISTINCT FROM OLD."documentIdHash"
       OR NEW."documentIdLast4" IS DISTINCT FROM OLD."documentIdLast4" THEN
      RAISE EXCEPTION 'Customer % is under legal hold and identity data cannot be changed', OLD."id"
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Customer_legal_hold_guard"
  BEFORE UPDATE OR DELETE ON "Customer"
  FOR EACH ROW EXECUTE FUNCTION "customer_legal_hold_guard"();

CREATE TRIGGER "Customer_legal_hold_no_truncate"
  BEFORE TRUNCATE ON "Customer"
  FOR EACH STATEMENT EXECUTE FUNCTION "customer_legal_hold_guard"();
