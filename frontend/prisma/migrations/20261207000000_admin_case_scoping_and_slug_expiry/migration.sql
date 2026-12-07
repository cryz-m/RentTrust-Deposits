-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaEnabledAt" TIMESTAMP(3),
ADD COLUMN     "mfaSecret" TEXT;

-- AlterTable
ALTER TABLE "DepositRequest" ADD COLUMN     "assignedMediatorId" TEXT,
ADD COLUMN     "publicSlugExpiresAt" TIMESTAMP(3);

-- Backfill legacy links with the conservative 90-day default so old rows are not permanent.
UPDATE "DepositRequest"
SET "publicSlugExpiresAt" = "createdAt" + INTERVAL '90 days'
WHERE "publicSlugExpiresAt" IS NULL;

-- CreateIndex
CREATE INDEX "DepositRequest_assignedMediatorId_idx" ON "DepositRequest"("assignedMediatorId");

-- CreateIndex
CREATE INDEX "DepositRequest_publicSlugExpiresAt_idx" ON "DepositRequest"("publicSlugExpiresAt");

-- AddForeignKey
ALTER TABLE "DepositRequest" ADD CONSTRAINT "DepositRequest_assignedMediatorId_fkey" FOREIGN KEY ("assignedMediatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
