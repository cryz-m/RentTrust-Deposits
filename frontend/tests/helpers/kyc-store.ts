import type { KycBackfillDb, LegacyNotesDepositRow } from "../../server/kyc/backfill.ts";
import type { KycCustomerRow, KycVerificationRow } from "../../server/kyc/service.ts";

type AuditRow = Record<string, unknown> & { id: string; createdAt: Date };

const customerDefaults = {
  userId: null,
  email: null,
  documentType: null,
  documentIdCiphertext: null,
  documentIdHash: null,
  documentIdLast4: null,
  retentionUntil: null,
  legalHold: false,
  legalHoldReason: null,
  legalHoldSetAt: null,
  erasedAt: null,
} satisfies Partial<KycCustomerRow>;

const verificationDefaults = {
  depositRequestId: null,
  status: "PENDING",
  source: "SELF_SERVICE",
  submittedById: null,
  reviewedById: null,
  reviewedAt: null,
  rejectionReason: null,
} satisfies Partial<KycVerificationRow>;

function sortRows<T extends object>(rows: T[], orderBy?: Record<string, unknown>): T[] {
  const entry = orderBy ? Object.entries(orderBy)[0] : undefined;
  if (!entry) return rows;
  const [field, direction] = entry;
  const value = (row: T) => (row as Record<string, unknown>)[field];
  return [...rows].sort((a, b) => {
    const av = value(a) instanceof Date ? (value(a) as Date).getTime() : String(value(a) ?? "");
    const bv = value(b) instanceof Date ? (value(b) as Date).getTime() : String(value(b) ?? "");
    if (av === bv) return 0;
    return (av < bv ? -1 : 1) * (direction === "desc" ? -1 : 1);
  });
}

function matchesCustomer(row: KycCustomerRow, where: Record<string, unknown>): boolean {
  if (typeof where.id === "string" && row.id !== where.id) return false;
  if (typeof where.userId === "string" && row.userId !== where.userId) return false;
  if (typeof where.email === "string" && row.email !== where.email) return false;
  if (typeof where.legalHold === "boolean" && row.legalHold !== where.legalHold) return false;
  if (where.erasedAt === null && row.erasedAt !== null) return false;
  if (where.erasedAt instanceof Date && row.erasedAt?.getTime() !== where.erasedAt.getTime()) return false;
  const retention = where.retentionUntil as { lte?: Date } | undefined;
  if (retention?.lte && (!row.retentionUntil || row.retentionUntil.getTime() > retention.lte.getTime())) return false;
  const or = where.OR as Array<Record<string, unknown>> | undefined;
  if (or && !or.some((candidate) => matchesCustomer(row, candidate))) return false;
  return true;
}

function matchesVerification(row: KycVerificationRow, where: Record<string, unknown>): boolean {
  if (typeof where.id === "string" && row.id !== where.id) return false;
  if (typeof where.customerId === "string" && row.customerId !== where.customerId) return false;
  if (typeof where.source === "string" && row.source !== where.source) return false;
  const depositRequestId = where.depositRequestId;
  if (typeof depositRequestId === "string" && row.depositRequestId !== depositRequestId) return false;
  if (depositRequestId && typeof depositRequestId === "object" && "not" in depositRequestId) {
    if ((depositRequestId as { not: unknown }).not === null && row.depositRequestId === null) return false;
  }
  return true;
}

export function createInMemoryKycStore() {
  const customers = new Map<string, KycCustomerRow>();
  const verifications = new Map<string, KycVerificationRow>();
  const deposits = new Map<string, LegacyNotesDepositRow>();
  const audits: AuditRow[] = [];
  let customerSeq = 0;
  let verificationSeq = 0;
  let auditSeq = 0;

  const store = {
    customers,
    verifications,
    deposits,
    audits,
    seedDeposit(deposit: LegacyNotesDepositRow) {
      deposits.set(deposit.id, { ...deposit, notes: deposit.notes ?? null });
    },
    customer: {
      findUnique: async ({ where }: { where: { id: string } }) => customers.get(where.id) ?? null,
      findFirst: async ({ where, orderBy }: { where: Record<string, unknown>; orderBy?: Record<string, unknown> }) =>
        sortRows([...customers.values()].filter((row) => matchesCustomer(row, where)), orderBy)[0] ?? null,
      findMany: async ({ where, take, orderBy }: { where: Record<string, unknown>; take?: number; orderBy?: Record<string, unknown> }) => {
        const rows = sortRows([...customers.values()].filter((row) => matchesCustomer(row, where)), orderBy);
        return take ? rows.slice(0, take) : rows;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date();
        const row = {
          ...customerDefaults,
          id: String(data.id ?? `cus_${++customerSeq}`),
          createdAt: now,
          updatedAt: now,
          ...data,
        } as KycCustomerRow;
        customers.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = customers.get(where.id);
        if (!existing) throw new Error(`Customer not found: ${where.id}`);
        const updated = { ...existing, ...data, updatedAt: new Date() } as KycCustomerRow;
        customers.set(where.id, updated);
        return updated;
      },
    },
    kycVerification: {
      findUnique: async ({ where }: { where: { id: string } }) => verifications.get(where.id) ?? null,
      findFirst: async ({ where, orderBy }: { where: Record<string, unknown>; orderBy?: Record<string, unknown> }) =>
        sortRows([...verifications.values()].filter((row) => matchesVerification(row, where)), orderBy)[0] ?? null,
      findMany: async ({ where, take, orderBy }: { where: Record<string, unknown>; take?: number; orderBy?: Record<string, unknown> }) => {
        const rows = sortRows([...verifications.values()].filter((row) => matchesVerification(row, where)), orderBy);
        return take ? rows.slice(0, take) : rows;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date();
        const row = {
          ...verificationDefaults,
          id: String(data.id ?? `kyc_${++verificationSeq}`),
          createdAt: now,
          updatedAt: now,
          ...data,
        } as KycVerificationRow;
        verifications.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = verifications.get(where.id);
        if (!existing) throw new Error(`KycVerification not found: ${where.id}`);
        const updated = { ...existing, ...data, updatedAt: new Date() } as KycVerificationRow;
        verifications.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const matched = [...verifications.values()].filter((row) => matchesVerification(row, where));
        for (const row of matched) verifications.set(row.id, { ...row, ...data } as KycVerificationRow);
        return { count: matched.length };
      },
    },
    depositRequest: {
      findUnique: async ({ where }: { where: { id: string } }) => deposits.get(where.id) ?? null,
      findMany: async ({ where, take, orderBy }: { where: Record<string, unknown>; take?: number; orderBy?: Record<string, unknown> }) => {
        const notesFilter = where.notes as { not?: unknown } | undefined;
        const rows = sortRows(
          [...deposits.values()].filter((row) => (notesFilter?.not === null ? row.notes !== null : true)),
          orderBy,
        );
        return take ? rows.slice(0, take) : rows;
      },
      update: async ({ where, data }: { where: { id: string }; data: { notes: string | null } }) => {
        const existing = deposits.get(where.id);
        if (!existing) throw new Error(`DepositRequest not found: ${where.id}`);
        const updated = { ...existing, ...data };
        deposits.set(where.id, updated);
        return updated;
      },
    },
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, id: `aud_${++auditSeq}`, createdAt: new Date() };
        audits.push(row);
        return row;
      },
    },
  };

  return store as typeof store & KycBackfillDb;
}
