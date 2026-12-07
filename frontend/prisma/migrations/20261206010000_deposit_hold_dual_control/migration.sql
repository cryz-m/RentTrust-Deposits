-- CreateEnum
CREATE TYPE "DepositHoldReleaseStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED');

-- AlterTable
ALTER TABLE "DepositHold"
ADD COLUMN "releaseStatus" "DepositHoldReleaseStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN "releaseRequestedById" TEXT,
ADD COLUMN "releaseRequestedByRole" "UserRole",
ADD COLUMN "releaseRequestedAt" TIMESTAMP(3),
ADD COLUMN "releaseRequestReason" TEXT,
ADD COLUMN "releaseApprovedById" TEXT,
ADD COLUMN "releaseApprovedByRole" "UserRole",
ADD COLUMN "releaseApprovedAt" TIMESTAMP(3),
ADD COLUMN "releaseDecisionReason" TEXT;

-- CreateIndex
CREATE INDEX "DepositHold_releaseStatus_idx" ON "DepositHold"("releaseStatus");
