-- CreateEnum
CREATE TYPE "DepositHoldType" AS ENUM ('SANCTIONS', 'LEGAL', 'MANUAL');

-- CreateEnum
CREATE TYPE "DepositHoldStatus" AS ENUM ('ACTIVE', 'RELEASED');

-- CreateTable
CREATE TABLE "DepositHold" (
    "id" TEXT NOT NULL,
    "depositRequestId" TEXT NOT NULL,
    "type" "DepositHoldType" NOT NULL,
    "status" "DepositHoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "reason" TEXT NOT NULL,
    "actorId" TEXT,
    "actorRole" "UserRole",
    "metadata" JSONB,
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "releaseReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepositHold_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepositHold_depositRequestId_status_idx" ON "DepositHold"("depositRequestId", "status");

-- CreateIndex
CREATE INDEX "DepositHold_status_idx" ON "DepositHold"("status");

-- AddForeignKey
ALTER TABLE "DepositHold" ADD CONSTRAINT "DepositHold_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
