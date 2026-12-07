-- CreateEnum
CREATE TYPE "PropertyDocumentType" AS ENUM ('ICT_DGT', 'MUNICIPAL_PATENT', 'LAND_USE', 'HEALTH', 'FIRE', 'CONDO');

-- CreateEnum
CREATE TYPE "PropertyDocumentStatus" AS ENUM ('PENDING', 'SUBMITTED', 'VERIFIED', 'REJECTED', 'EXPIRED', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "IctVerificationStatus" AS ENUM ('NOT_SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StayReviewStatus" AS ENUM ('NOT_REQUIRED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "Property"
ADD COLUMN "ictVerificationStatus" "IctVerificationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
ADD COLUMN "ictVerifiedAt" TIMESTAMP(3),
ADD COLUMN "swornDeclarationAcceptedAt" TIMESTAMP(3),
ADD COLUMN "swornDeclarationVersion" TEXT,
ADD COLUMN "accessibilityFeatures" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "accessibilityNotes" TEXT;

-- AlterTable
ALTER TABLE "DepositRequest"
ADD COLUMN "stayLengthDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "stayReviewStatus" "StayReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
ADD COLUMN "stayReviewNote" TEXT,
ADD COLUMN "stayReviewedAt" TIMESTAMP(3),
ADD COLUMN "stayReviewedById" TEXT;

-- CreateTable
CREATE TABLE "PropertyDocument" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "type" "PropertyDocumentType" NOT NULL,
    "status" "PropertyDocumentStatus" NOT NULL DEFAULT 'PENDING',
    "documentNumber" TEXT,
    "documentUrl" TEXT,
    "issuedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PropertyDocument_propertyId_type_key" ON "PropertyDocument"("propertyId", "type");

-- CreateIndex
CREATE INDEX "PropertyDocument_propertyId_status_idx" ON "PropertyDocument"("propertyId", "status");

-- CreateIndex
CREATE INDEX "PropertyDocument_status_idx" ON "PropertyDocument"("status");

-- CreateIndex
CREATE INDEX "PropertyDocument_expiresAt_idx" ON "PropertyDocument"("expiresAt");

-- CreateIndex
CREATE INDEX "Property_ictVerificationStatus_idx" ON "Property"("ictVerificationStatus");

-- CreateIndex
CREATE INDEX "DepositRequest_stayReviewStatus_idx" ON "DepositRequest"("stayReviewStatus");

-- AddForeignKey
ALTER TABLE "PropertyDocument" ADD CONSTRAINT "PropertyDocument_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
