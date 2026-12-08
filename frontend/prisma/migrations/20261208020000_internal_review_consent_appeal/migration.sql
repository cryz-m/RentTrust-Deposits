-- AlterEnum
ALTER TYPE "ClaimDisputeStatus" ADD VALUE IF NOT EXISTS 'PROPOSED_RESOLUTION';
ALTER TYPE "ClaimDisputeStatus" ADD VALUE IF NOT EXISTS 'APPEALED';

-- AlterTable
ALTER TABLE "ClaimDispute" ADD COLUMN     "proposedHostAmount" DECIMAL(18,6),
ADD COLUMN     "proposedGuestAmount" DECIMAL(18,6),
ADD COLUMN     "proposedResolutionAt" TIMESTAMP(3),
ADD COLUMN     "hostResolutionConsentAt" TIMESTAMP(3),
ADD COLUMN     "guestResolutionConsentAt" TIMESTAMP(3),
ADD COLUMN     "appealDeadlineAt" TIMESTAMP(3),
ADD COLUMN     "appealedAt" TIMESTAMP(3),
ADD COLUMN     "appealedById" TEXT,
ADD COLUMN     "appealReason" TEXT;
