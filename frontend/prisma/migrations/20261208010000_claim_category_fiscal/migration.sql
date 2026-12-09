-- CreateEnum
CREATE TYPE "ClaimCategory" AS ENUM ('DAMAGE', 'KEYS', 'EXTRA_CONSUMPTION', 'UNPAID_RENT');

-- AlterTable
ALTER TABLE "ClaimDispute" ADD COLUMN "category" "ClaimCategory" NOT NULL DEFAULT 'DAMAGE';
