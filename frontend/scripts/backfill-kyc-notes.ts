import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../prisma/generated/client/client.ts";
import { backfillKycFromDepositNotes, type KycBackfillDb } from "../server/kyc/backfill.ts";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to run the KYC notes backfill.");
  const rawLimit = Number(process.argv[2] ?? process.env.KYC_BACKFILL_LIMIT);
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : undefined;

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const summary = await backfillKycFromDepositNotes({ limit }, { db: prisma as unknown as KycBackfillDb });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
