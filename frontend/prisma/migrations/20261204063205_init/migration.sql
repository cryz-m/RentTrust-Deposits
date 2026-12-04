-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('GUEST', 'HOST', 'ADMIN_MEDIATOR');

-- CreateEnum
CREATE TYPE "PropertyType" AS ENUM ('HOTEL', 'AIRBNB', 'VACATION_RENTAL', 'OTHER');

-- CreateEnum
CREATE TYPE "DepositStatus" AS ENUM ('DRAFT', 'PENDING_FUND', 'FUNDED', 'CHECKED_IN', 'CHECKOUT_REVIEW', 'CLAIM_PROPOSED', 'DISPUTE_OPEN', 'RELEASED', 'RESOLVED_SPLIT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EscrowNetwork" AS ENUM ('TESTNET', 'MAINNET');

-- CreateEnum
CREATE TYPE "EvidenceStage" AS ENUM ('ARRIVAL_2H', 'CHECKOUT_CLAIM', 'DISPUTE_RESPONSE');

-- CreateEnum
CREATE TYPE "ClaimDisputeStatus" AS ENUM ('PROPOSED', 'ACCEPTED_BY_GUEST', 'DISPUTED', 'RESOLVED_SPLIT', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'GUEST',
    "stellarPublicKey" TEXT,
    "emailVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Property" (
    "id" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PropertyType" NOT NULL,
    "description" TEXT,
    "address" TEXT,
    "countryCode" TEXT NOT NULL DEFAULT 'CR',
    "currency" TEXT NOT NULL DEFAULT 'USDC',
    "defaultDepositAmount" DECIMAL(18,6),
    "reviewWindowHours" INTEGER NOT NULL DEFAULT 48,
    "arrivalEvidenceWindowHours" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Property_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepositRequest" (
    "id" TEXT NOT NULL,
    "publicSlug" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "guestId" TEXT,
    "guestEmail" TEXT NOT NULL,
    "guestName" TEXT,
    "reservationCode" TEXT,
    "amount" DECIMAL(18,6) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USDC',
    "status" "DepositStatus" NOT NULL DEFAULT 'DRAFT',
    "checkInAt" TIMESTAMP(3) NOT NULL,
    "checkoutAt" TIMESTAMP(3) NOT NULL,
    "checkedInAt" TIMESTAMP(3),
    "arrivalEvidenceEndsAt" TIMESTAMP(3),
    "reviewDeadlineAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepositRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EscrowRecord" (
    "id" TEXT NOT NULL,
    "depositRequestId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "network" "EscrowNetwork" NOT NULL DEFAULT 'TESTNET',
    "assetCode" TEXT NOT NULL DEFAULT 'USDC',
    "assetIssuer" TEXT NOT NULL,
    "approverAddress" TEXT NOT NULL,
    "serviceProviderAddress" TEXT NOT NULL,
    "releaseSignerAddress" TEXT NOT NULL,
    "disputeResolverAddress" TEXT NOT NULL,
    "platformAddress" TEXT NOT NULL,
    "platformFeeBps" INTEGER NOT NULL DEFAULT 100,
    "expectedAmount" DECIMAL(18,6) NOT NULL,
    "fundedAmount" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "releasedToGuestAmount" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "releasedToHostAmount" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "deployTxHash" TEXT,
    "fundTxHash" TEXT,
    "releaseTxHash" TEXT,
    "fundedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EscrowRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceFile" (
    "id" TEXT NOT NULL,
    "depositRequestId" TEXT NOT NULL,
    "claimDisputeId" TEXT,
    "uploaderId" TEXT NOT NULL,
    "uploaderRole" "UserRole" NOT NULL,
    "stage" "EvidenceStage" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalFilename" TEXT,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256Hash" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimDispute" (
    "id" TEXT NOT NULL,
    "depositRequestId" TEXT NOT NULL,
    "proposedById" TEXT NOT NULL,
    "claimedAmount" DECIMAL(18,6) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USDC',
    "reason" TEXT NOT NULL,
    "status" "ClaimDisputeStatus" NOT NULL DEFAULT 'PROPOSED',
    "guestRespondedAt" TIMESTAMP(3),
    "guestResponseNote" TEXT,
    "mediatorId" TEXT,
    "mediatorResolutionNote" TEXT,
    "resolvedHostAmount" DECIMAL(18,6),
    "resolvedGuestAmount" DECIMAL(18,6),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClaimDispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "depositRequestId" TEXT,
    "actorId" TEXT,
    "actorRole" "UserRole",
    "eventType" TEXT NOT NULL,
    "fromStatus" "DepositStatus",
    "toStatus" "DepositStatus",
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_stellarPublicKey_key" ON "User"("stellarPublicKey");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX "Property_hostId_idx" ON "Property"("hostId");

-- CreateIndex
CREATE INDEX "Property_type_idx" ON "Property"("type");

-- CreateIndex
CREATE UNIQUE INDEX "DepositRequest_publicSlug_key" ON "DepositRequest"("publicSlug");

-- CreateIndex
CREATE INDEX "DepositRequest_status_idx" ON "DepositRequest"("status");

-- CreateIndex
CREATE INDEX "DepositRequest_checkoutAt_idx" ON "DepositRequest"("checkoutAt");

-- CreateIndex
CREATE INDEX "DepositRequest_status_checkoutAt_idx" ON "DepositRequest"("status", "checkoutAt");

-- CreateIndex
CREATE INDEX "DepositRequest_propertyId_idx" ON "DepositRequest"("propertyId");

-- CreateIndex
CREATE INDEX "DepositRequest_hostId_idx" ON "DepositRequest"("hostId");

-- CreateIndex
CREATE INDEX "DepositRequest_guestId_idx" ON "DepositRequest"("guestId");

-- CreateIndex
CREATE INDEX "DepositRequest_guestEmail_idx" ON "DepositRequest"("guestEmail");

-- CreateIndex
CREATE UNIQUE INDEX "EscrowRecord_depositRequestId_key" ON "EscrowRecord"("depositRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "EscrowRecord_contractId_key" ON "EscrowRecord"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "EscrowRecord_engagementId_key" ON "EscrowRecord"("engagementId");

-- CreateIndex
CREATE INDEX "EscrowRecord_network_idx" ON "EscrowRecord"("network");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceFile_storageKey_key" ON "EvidenceFile"("storageKey");

-- CreateIndex
CREATE INDEX "EvidenceFile_depositRequestId_stage_idx" ON "EvidenceFile"("depositRequestId", "stage");

-- CreateIndex
CREATE INDEX "EvidenceFile_claimDisputeId_idx" ON "EvidenceFile"("claimDisputeId");

-- CreateIndex
CREATE INDEX "EvidenceFile_uploaderId_idx" ON "EvidenceFile"("uploaderId");

-- CreateIndex
CREATE INDEX "EvidenceFile_sha256Hash_idx" ON "EvidenceFile"("sha256Hash");

-- CreateIndex
CREATE INDEX "ClaimDispute_depositRequestId_status_idx" ON "ClaimDispute"("depositRequestId", "status");

-- CreateIndex
CREATE INDEX "ClaimDispute_status_idx" ON "ClaimDispute"("status");

-- CreateIndex
CREATE INDEX "ClaimDispute_mediatorId_idx" ON "ClaimDispute"("mediatorId");

-- CreateIndex
CREATE INDEX "AuditEvent_depositRequestId_createdAt_idx" ON "AuditEvent"("depositRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_actorId_idx" ON "AuditEvent"("actorId");

-- CreateIndex
CREATE INDEX "AuditEvent_eventType_idx" ON "AuditEvent"("eventType");

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositRequest" ADD CONSTRAINT "DepositRequest_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositRequest" ADD CONSTRAINT "DepositRequest_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositRequest" ADD CONSTRAINT "DepositRequest_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscrowRecord" ADD CONSTRAINT "EscrowRecord_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceFile" ADD CONSTRAINT "EvidenceFile_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceFile" ADD CONSTRAINT "EvidenceFile_claimDisputeId_fkey" FOREIGN KEY ("claimDisputeId") REFERENCES "ClaimDispute"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvidenceFile" ADD CONSTRAINT "EvidenceFile_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimDispute" ADD CONSTRAINT "ClaimDispute_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimDispute" ADD CONSTRAINT "ClaimDispute_proposedById_fkey" FOREIGN KEY ("proposedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimDispute" ADD CONSTRAINT "ClaimDispute_mediatorId_fkey" FOREIGN KEY ("mediatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_depositRequestId_fkey" FOREIGN KEY ("depositRequestId") REFERENCES "DepositRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
