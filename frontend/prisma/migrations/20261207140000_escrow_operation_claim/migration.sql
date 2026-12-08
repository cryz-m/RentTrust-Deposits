-- AlterTable
ALTER TABLE "DepositRequest" ADD COLUMN     "escrowOperation" TEXT,
ADD COLUMN     "escrowOperationStartedAt" TIMESTAMP(3),
ADD COLUMN     "escrowOperationTxHash" TEXT;

-- CreateIndex
CREATE INDEX "DepositRequest_escrowOperation_escrowOperationStartedAt_idx" ON "DepositRequest"("escrowOperation", "escrowOperationStartedAt");

