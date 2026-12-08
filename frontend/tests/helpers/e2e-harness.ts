import { randomUUID } from "node:crypto";
import { assertDepositTransition, type DepositStatus } from "../../lib/deposit-state-machine.ts";
import type { TransitionDepositInput } from "../../server/deposits/transitions.ts";
import { TestnetMockRailProvider } from "../../server/payments/rail-provider.ts";
import { deriveDeterministicStellarKeypair } from "../../server/stellar/strkey.ts";
import { DeterministicTestnetWalletProvider, ensureUserEmbeddedWallet, signUserTransactionXdr } from "../../server/wallet/embedded-wallet.ts";
import { createEscrowTestDeps } from "./escrow-test-deps.ts";

type Row = Record<string, unknown> & { id: string };
const id = (p: string) => `${p}_${randomUUID().slice(0, 8)}`;

export function createInMemoryE2EStore() {
  const users = new Map<string, Row>(), properties = new Map<string, Row>(), deposits = new Map<string, Row>();
  const escrows = new Map<string, Row>(), claims = new Map<string, Row>(), evidence = new Map<string, Row>();
  const holds = new Map<string, Row>();
  const audits: Row[] = [];

  const hydrate = (d: Row, inc?: Record<string, unknown>): Row => {
    const out: Row = { ...d };
    if (inc?.property) out.property = properties.get(String(d.propertyId)) ?? null;
    if (inc?.host) out.host = users.get(String(d.hostId)) ?? null;
    if (inc?.guest) out.guest = d.guestId ? (users.get(String(d.guestId)) ?? null) : null;
    if (inc?.escrowRecord) out.escrowRecord = [...escrows.values()].find((e) => e.depositRequestId === d.id) ?? null;
    if (inc?.evidenceFiles) out.evidenceFiles = [...evidence.values()].filter((e) => e.depositRequestId === d.id);
    if (inc?.claimsDisputes) {
      const list = [...claims.values()].filter((c) => c.depositRequestId === d.id)
        .sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime());
      const take = typeof inc.claimsDisputes === "object" ? (inc.claimsDisputes as { take?: number }).take : undefined;
      out.claimsDisputes = take ? list.slice(0, take) : list;
    }
    return out;
  };

  const base = {
    users, properties, deposits, escrows, claims, evidence, holds, audits,
    user: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: String(data.id ?? id("usr")), stellarPublicKey: null, ...data };
        users.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) =>
        users.has(where.id) ? ({ ...users.get(where.id)! } as { id: string; stellarPublicKey: string | null }) : null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = users.get(where.id);
        if (!u) throw new Error(`User not found: ${where.id}`);
        return Object.assign(u, data, { updatedAt: new Date() });
      },
    },
    property: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: String(data.id ?? id("prop")), isActive: true, reviewWindowHours: 48, currency: "USDC", ...data };
        properties.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => (properties.get(where.id) as never) ?? null,
    },
    depositRequest: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const ts = new Date();
        const row: Row = { id: String(data.id ?? id("dep")), guestId: null, createdAt: ts, updatedAt: ts, ...data };
        deposits.set(row.id, row);
        return row as never;
      },
      findUnique: async ({ where, include }: { where: { id: string }; include?: Record<string, unknown> }) =>
        (deposits.has(where.id) ? hydrate(deposits.get(where.id)!, include) : null) as never,
      findMany: async ({ where = {}, take, select, include }: { where?: Record<string, unknown>; take?: number; select?: Record<string, boolean>; include?: Record<string, unknown> }) => {
        const statusIn = (where.status as { in?: DepositStatus[] } | undefined)?.in;
        const lte = (where.reviewDeadlineAt as { lte?: Date } | undefined)?.lte;
        const noneClaims = (where.claimsDisputes as { none?: { status?: { in?: string[] } } } | undefined)?.none?.status?.in;
        const rows = [...deposits.values()].filter((d) =>
          (!where.hostId || d.hostId === where.hostId) &&
          (!where.assignedMediatorId || d.assignedMediatorId === where.assignedMediatorId) &&
          (typeof where.status !== "string" || d.status === where.status) &&
          (!statusIn || statusIn.includes(d.status as DepositStatus)) &&
          (!lte || (d.reviewDeadlineAt && new Date(d.reviewDeadlineAt as Date | string) <= lte)) &&
          (!noneClaims || ![...claims.values()].some((c) => c.depositRequestId === d.id && noneClaims.includes(String(c.status)))),
        );
        return (take ? rows.slice(0, take) : rows).map((d) => (select?.id ? { id: d.id } : hydrate(d, include))) as never;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const d = deposits.get(where.id);
        if (!d) throw new Error(`Deposit not found: ${where.id}`);
        return Object.assign(d, data, { updatedAt: new Date() }) as never;
      },
      // Compare-and-swap used by escrow-operation.ts: equality on scalars, `status.in` and `escrowRecord.is: null`.
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const d = deposits.get(String(where.id));
        if (!d) return { count: 0 };
        for (const [key, expected] of Object.entries(where)) {
          if (key === "id") continue;
          if (key === "status") {
            if (!(expected as { in: string[] }).in.includes(String(d.status))) return { count: 0 };
          } else if (key === "escrowRecord") {
            if ([...escrows.values()].some((e) => e.depositRequestId === d.id)) return { count: 0 };
          } else {
            const actual = d[key] ?? null;
            const same = expected instanceof Date && actual instanceof Date ? expected.getTime() === actual.getTime() : actual === expected;
            if (!same) return { count: 0 };
          }
        }
        Object.assign(d, data, { updatedAt: new Date() });
        return { count: 1 };
      },
    },
    depositHold: {
      findMany: async ({ where }: { where: { depositRequestId: string; status: string } }) =>
        [...holds.values()]
          .filter((h) => h.depositRequestId === where.depositRequestId && h.status === where.status)
          .sort((a, b) => new Date(String(b.placedAt)).getTime() - new Date(String(a.placedAt)).getTime()) as never,
    },
    escrowRecord: {
      upsert: async ({ where, create, update }: { where: { depositRequestId: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => {
        const existing = [...escrows.values()].find((e) => e.depositRequestId === where.depositRequestId);
        if (existing) return Object.assign(existing, update, { updatedAt: new Date() }) as never;
        const row: Row = { id: id("esc"), releasedToGuestAmount: 0, releasedToHostAmount: 0, resolvedAt: null, ...create };
        escrows.set(row.id, row);
        return { ...row } as never;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const e = escrows.get(where.id);
        if (!e) throw new Error(`Escrow not found: ${where.id}`);
        return Object.assign(e, data, { updatedAt: new Date() }) as never;
      },
    },
    claimDispute: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: id("clm"), createdAt: new Date(), guestResponseNote: null, ...data };
        claims.set(row.id, row);
        return { ...row } as never;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const c = claims.get(where.id);
        if (!c) throw new Error(`Claim not found: ${where.id}`);
        return Object.assign(c, data, { updatedAt: new Date() }) as never;
      },
    },
    evidenceFile: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: id("ev"), claimDisputeId: null, createdAt: new Date(), ...data };
        evidence.set(row.id, row);
        return row;
      },
      findMany: async ({ where }: { where: { id: { in: string[] }; depositRequestId: string; verifiedAt?: { not: null } } }) =>
        [...evidence.values()].filter((e) => e.depositRequestId === where.depositRequestId && where.id.in.includes(e.id) && (!where.verifiedAt || e.verifiedAt != null)).map((e) => ({ id: e.id })),
      updateMany: async ({ where, data }: { where: { id: { in: string[] }; depositRequestId: string; verifiedAt?: { not: null } }; data: Record<string, unknown> }) => {
        const matched = [...evidence.values()].filter((e) => e.depositRequestId === where.depositRequestId && where.id.in.includes(e.id) && (!where.verifiedAt || e.verifiedAt != null));
        matched.forEach((e) => Object.assign(e, data));
        return { count: matched.length };
      },
    },
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Row = { id: `aud_${audits.length + 1}`, createdAt: new Date(), ...data };
        audits.push(row);
        return row;
      },
      findFirst: async ({ where }: { where: { depositRequestId: string; eventType: string } }) =>
        (audits.find((a) => a.depositRequestId === where.depositRequestId && a.eventType === where.eventType) as { id: string } | undefined) ?? null,
    },
  };

  return { ...base, $transaction: async <T>(fn: (tx: typeof base) => Promise<T>) => fn(base) };
}

export function createE2EDeps(store = createInMemoryE2EStore()) {
  const walletProvider = new DeterministicTestnetWalletProvider("e2e-testnet-wallet-secret");
  // Trustless Work stand-in that checks request bodies and verifies each envelope's signer.
  const tw = createEscrowTestDeps({ platformFeePercent: 1 });
  // Account/trustline onboarding hits Horizon; the e2e flow stubs it out.
  const walletDeps = { userStore: store.user as never, provider: walletProvider, onboard: async () => ({ ready: true as const, sponsored: false }) };
  const transitionStatus = async ({ depositRequestId, toStatus, actorId, actorRole, eventType = "DEPOSIT_STATUS_CHANGED", metadata }: TransitionDepositInput) =>
    store.$transaction(async (tx) => {
      const existing = (await tx.depositRequest.findUnique({ where: { id: depositRequestId } })) as Row | null;
      if (!existing) throw new Error(`DepositRequest not found: ${depositRequestId}`);
      assertDepositTransition(existing.status as DepositStatus, toStatus);
      const ts = new Date();
      const updated = await tx.depositRequest.update({
        where: { id: depositRequestId },
        data: { status: toStatus, ...(toStatus === "CHECKED_IN" ? { checkedInAt: ts } : {}), ...(toStatus === "RELEASED" ? { releasedAt: ts } : {}), ...(toStatus === "CANCELLED" ? { cancelledAt: ts } : {}) },
      });
      await tx.auditEvent.create({ data: { depositRequestId, actorId: actorId ?? null, actorRole: actorRole ?? null, eventType, fromStatus: existing.status, toStatus, metadata } });
      return updated;
    });

  return {
    store,
    deriveKeypair: (userId: string) => deriveDeterministicStellarKeypair(userId, "e2e-testnet-wallet-secret"),
    tw,
    deps: {
      ...tw.deps,
      db: store,
      paymentRail: new TestnetMockRailProvider(),
      ensureWallet: (userId: string, email: string) => ensureUserEmbeddedWallet(userId, email, { ...walletDeps, onboarding: "required" }),
      signXdr: (userId: string, xdr: string) => signUserTransactionXdr(userId, xdr, walletDeps),
      transitionStatus,
    },
  };
}
