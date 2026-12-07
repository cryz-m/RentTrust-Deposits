-- CreateEnum
CREATE TYPE "StayRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "isPublic" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "StayRequest" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "guestEmail" TEXT NOT NULL,
    "guestName" TEXT,
    "guestPhone" TEXT,
    "message" TEXT,
    "checkInAt" TIMESTAMP(3) NOT NULL,
    "checkoutAt" TIMESTAMP(3) NOT NULL,
    "status" "StayRequestStatus" NOT NULL DEFAULT 'PENDING',
    "depositRequestId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StayRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StayRequest_depositRequestId_key" ON "StayRequest"("depositRequestId");

-- CreateIndex
CREATE INDEX "StayRequest_hostId_status_idx" ON "StayRequest"("hostId", "status");

-- CreateIndex
CREATE INDEX "StayRequest_guestId_idx" ON "StayRequest"("guestId");

-- CreateIndex
CREATE INDEX "StayRequest_propertyId_idx" ON "StayRequest"("propertyId");

-- CreateIndex
CREATE INDEX "Property_isPublic_isActive_idx" ON "Property"("isPublic", "isActive");

-- AddForeignKey
ALTER TABLE "StayRequest" ADD CONSTRAINT "StayRequest_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayRequest" ADD CONSTRAINT "StayRequest_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayRequest" ADD CONSTRAINT "StayRequest_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayRequest" ADD CONSTRAINT "StayRequest_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
