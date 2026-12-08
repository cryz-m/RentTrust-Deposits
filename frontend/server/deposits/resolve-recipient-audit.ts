import { captureServerError, logStructured } from "../observability/logger.ts";
import {
  fetchWithRetry,
  getHorizonUrl,
  getUsdcAsset,
  type FetchLike,
  type FetchRetryOptions,
} from "../stellar/transactions.ts";

export const ESCROW_UNAUTHORIZED_RECIPIENT_ALERT_EVENT = "ESCROW_UNAUTHORIZED_RECIPIENT_ALERT";

export interface AllowedEscrowParties {
  approverAddress: string;
  serviceProviderAddress: string;
  platformAddress: string;
}

export interface ResolvePayoutRecipient {
  to: string;
  amount: string;
  effectType: string;
}

export interface FetchResolveTxPayoutDeps {
  fetchFn?: FetchLike;
  horizonUrl?: string;
  retry?: FetchRetryOptions;
  assetCode?: string;
  assetIssuer?: string;
}

export type CaptureErrorFn = (
  error: unknown,
  context?: Record<string, unknown>,
) => Promise<unknown>;

export interface ReconcileEscrowRecord {
  depositRequestId: string;
  contractId: string;
  releaseTxHash: string | null;
  resolvedAt?: Date | null;
  approverAddress: string;
  serviceProviderAddress: string;
  platformAddress: string;
  assetCode?: string;
  assetIssuer?: string;
}

export interface ResolveRecipientAuditDb {
  auditEvent: {
    findMany?(args: {
      where: { depositRequestId: string; eventType: string };
      select?: { id: boolean; metadata: boolean };
    }): Promise<Array<{ id?: string; metadata?: unknown }>>;
    findFirst?(args: {
      where: Record<string, unknown>;
      select?: { id: boolean; metadata: boolean };
    }): Promise<{ id?: string; metadata?: unknown } | null>;
    create(args: {
      data: {
        depositRequestId: string;
        actorId?: string | null;
        actorRole?: "GUEST" | "HOST" | "ADMIN_MEDIATOR" | null;
        eventType: string;
        metadata?: Record<string, unknown> | null;
      };
    }): Promise<unknown>;
  };
  escrowRecord?: {
    findMany(args: {
      where: Record<string, unknown>;
      orderBy?: Record<string, "asc" | "desc">;
      take?: number;
    }): Promise<ReconcileEscrowRecord[]>;
  };
}

export interface AuditResolveDisputeRecipientsInput extends AllowedEscrowParties {
  depositRequestId: string;
  contractId: string;
  txHash: string;
  assetCode?: string;
  assetIssuer?: string;
  extraAllowed?: string[];
}

export interface AuditResolveDisputeRecipientsDeps {
  db?: ResolveRecipientAuditDb;
  fetchFn?: FetchLike;
  horizonUrl?: string;
  retry?: FetchRetryOptions;
  captureError?: CaptureErrorFn;
}

export type AuditResolveDisputeRecipientsResult =
  | {
      ok: true;
      txHash: string;
      unauthorizedRecipients: [];
      observedRecipients: string[];
      allowedRecipients: string[];
    }
  | {
      ok: false;
      txHash: string;
      unauthorizedRecipients: string[];
      observedRecipients: string[];
      allowedRecipients: string[];
    };

export interface ReconcileResolvedDisputeDeps extends AuditResolveDisputeRecipientsDeps {
  limit?: number;
  includeAllReleased?: boolean;
}

export interface ReconcileResolvedDisputeError {
  depositRequestId: string;
  contractId: string;
  txHash: string;
  message: string;
}

export interface ReconcileResolvedDisputeSummary {
  checked: number;
  alerts: number;
  errors: ReconcileResolvedDisputeError[];
}

interface HorizonEffectRecord {
  type?: unknown;
  account?: unknown;
  amount?: unknown;
  asset_code?: unknown;
  asset_issuer?: unknown;
}

interface HorizonEffectsResponse {
  _embedded?: {
    records?: HorizonEffectRecord[];
  };
  records?: HorizonEffectRecord[];
}

function addNonEmpty(target: Set<string>, value: string | null | undefined): void {
  const trimmed = value?.trim();
  if (trimmed) target.add(trimmed);
}

/**
 * Builds the allowlist of Stellar addresses permitted to receive USDC in a `resolveDispute`
 * payout: host (`approverAddress`), guest (`serviceProviderAddress`), `platformAddress`,
 * optional `TRUSTLESS_WORK_FEE_ADDRESS` env entries (comma-separated), and `extraAllowed`.
 */
export function getAllowedResolveRecipients(
  escrow: AllowedEscrowParties,
  extraAllowed?: string[],
): Set<string> {
  const allowed = new Set<string>();
  addNonEmpty(allowed, escrow.approverAddress);
  addNonEmpty(allowed, escrow.serviceProviderAddress);
  addNonEmpty(allowed, escrow.platformAddress);

  const envFeeAddresses = process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  if (envFeeAddresses) {
    for (const entry of envFeeAddresses.split(",")) {
      addNonEmpty(allowed, entry);
    }
  }

  if (extraAllowed) {
    for (const entry of extraAllowed) {
      addNonEmpty(allowed, entry);
    }
  }

  return allowed;
}

/**
 * Fetches Horizon transaction effects for `txHash` and returns `account_credited` payouts
 * matching the configured escrow USDC asset.
 */
export async function fetchResolveTxPayoutRecipients(
  txHash: string,
  deps: FetchResolveTxPayoutDeps = {},
): Promise<ResolvePayoutRecipient[]> {
  const normalizedTxHash = txHash.trim();
  if (!normalizedTxHash) {
    throw new Error("Transaction hash is required to fetch resolve payout recipients.");
  }

  const horizonUrl = (deps.horizonUrl ?? getHorizonUrl()).replace(/\/+$/, "");
  const fetchFn = deps.fetchFn ?? fetch;
  const fallbackAsset = deps.assetCode && deps.assetIssuer ? null : getUsdcAsset();
  const expectedAssetCode = deps.assetCode?.trim() || fallbackAsset!.getCode();
  const expectedAssetIssuer = deps.assetIssuer?.trim() || fallbackAsset!.getIssuer();

  const url = `${horizonUrl}/transactions/${encodeURIComponent(normalizedTxHash)}/effects?limit=200`;
  const res = await fetchWithRetry(fetchFn, url, undefined, deps.retry);

  if (!res.ok) {
    const error = new Error(
      `Horizon effects lookup failed (${res.status}) for ${normalizedTxHash}.`,
    ) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }

  const payload = (await res.json()) as HorizonEffectsResponse;
  const records = Array.isArray(payload._embedded?.records)
    ? payload._embedded.records
    : Array.isArray(payload.records)
      ? payload.records
      : [];

  const recipients: ResolvePayoutRecipient[] = [];
  for (const effect of records) {
    if (effect.type !== "account_credited") continue;
    if (effect.asset_code !== expectedAssetCode || effect.asset_issuer !== expectedAssetIssuer) {
      continue;
    }
    if (typeof effect.account !== "string" || !effect.account.trim()) continue;
    const amount = typeof effect.amount === "string" ? effect.amount : String(effect.amount ?? "");
    recipients.push({
      to: effect.account.trim(),
      amount,
      effectType: "account_credited",
    });
  }

  return recipients;
}

function metadataMatchesTxHash(metadata: unknown, txHash: string): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  return (metadata as Record<string, unknown>).txHash === txHash;
}

async function hasRecordedRecipientAlert(
  db: ResolveRecipientAuditDb,
  depositRequestId: string,
  txHash: string,
): Promise<boolean> {
  if (typeof db.auditEvent.findMany === "function") {
    const existing = await db.auditEvent.findMany({
      where: {
        depositRequestId,
        eventType: ESCROW_UNAUTHORIZED_RECIPIENT_ALERT_EVENT,
      },
      select: { id: true, metadata: true },
    });
    return existing.some((row) => metadataMatchesTxHash(row.metadata, txHash));
  }

  if (typeof db.auditEvent.findFirst === "function") {
    const existing = await db.auditEvent.findFirst({
      where: {
        depositRequestId,
        eventType: ESCROW_UNAUTHORIZED_RECIPIENT_ALERT_EVENT,
      },
      select: { id: true, metadata: true },
    });
    return existing ? metadataMatchesTxHash(existing.metadata, txHash) : false;
  }

  return false;
}

async function resolveAuditDb(deps?: AuditResolveDisputeRecipientsDeps): Promise<ResolveRecipientAuditDb> {
  if (deps?.db) return deps.db;
  return (await import("@/server/db")).prisma as unknown as ResolveRecipientAuditDb;
}

/**
 * Verifies on-chain USDC recipients of a `resolveDispute` transaction against the escrow's
 * allowed party/platform addresses. Emits a high-severity alert and idempotent `AuditEvent` when
 * any recipient is outside the allowlist.
 */
export async function auditResolveDisputeRecipients(
  input: AuditResolveDisputeRecipientsInput,
  deps: AuditResolveDisputeRecipientsDeps = {},
): Promise<AuditResolveDisputeRecipientsResult> {
  const allowedSet = getAllowedResolveRecipients(
    {
      approverAddress: input.approverAddress,
      serviceProviderAddress: input.serviceProviderAddress,
      platformAddress: input.platformAddress,
    },
    input.extraAllowed,
  );
  const allowedRecipients = Array.from(allowedSet);

  const payouts = await fetchResolveTxPayoutRecipients(input.txHash, {
    fetchFn: deps.fetchFn,
    horizonUrl: deps.horizonUrl,
    retry: deps.retry,
    assetCode: input.assetCode,
    assetIssuer: input.assetIssuer,
  });

  const observedRecipients = Array.from(new Set(payouts.map((payout) => payout.to)));
  const unauthorizedRecipients = observedRecipients.filter((recipient) => !allowedSet.has(recipient));

  if (unauthorizedRecipients.length === 0) {
    return {
      ok: true,
      txHash: input.txHash,
      unauthorizedRecipients: [],
      observedRecipients,
      allowedRecipients,
    };
  }

  const db = await resolveAuditDb(deps);
  const alreadyRecorded = await hasRecordedRecipientAlert(db, input.depositRequestId, input.txHash);

  if (!alreadyRecorded) {
    const captureError = deps.captureError ?? captureServerError;
    await captureError(
      new Error(
        `Unauthorized resolveDispute payout recipient(s) detected for deposit ${input.depositRequestId} (tx ${input.txHash}).`,
      ),
      {
        severity: "high",
        event: "escrow_unauthorized_resolve_recipient",
        depositRequestId: input.depositRequestId,
        contractId: input.contractId,
        txHash: input.txHash,
        unauthorizedRecipients,
        allowedRecipients,
      },
    );

    await db.auditEvent.create({
      data: {
        depositRequestId: input.depositRequestId,
        actorId: null,
        actorRole: null,
        eventType: ESCROW_UNAUTHORIZED_RECIPIENT_ALERT_EVENT,
        metadata: {
          contractId: input.contractId,
          txHash: input.txHash,
          unauthorizedRecipients,
          observedRecipients,
          allowedRecipients,
        },
      },
    });
  }

  return {
    ok: false,
    txHash: input.txHash,
    unauthorizedRecipients,
    observedRecipients,
    allowedRecipients,
  };
}

/**
 * Scans resolved escrow records with a recorded `releaseTxHash` and `resolvedAt` timestamp and
 * audits their on-chain recipients without aborting the batch on per-transaction Horizon errors.
 */
export async function reconcileResolvedDisputeRecipients(
  deps: ReconcileResolvedDisputeDeps = {},
): Promise<ReconcileResolvedDisputeSummary> {
  const db = await resolveAuditDb(deps);
  if (!db.escrowRecord) {
    throw new Error("EscrowRecord store is unavailable.");
  }

  const records = await db.escrowRecord.findMany({
    where: {
      releaseTxHash: { not: null },
      resolvedAt: { not: null },
      ...(deps.includeAllReleased ? {} : { depositRequest: { status: "RESOLVED_SPLIT" } }),
    },
    orderBy: { resolvedAt: "desc" },
    ...(deps.limit ? { take: deps.limit } : {}),
  });

  let checked = 0;
  let alerts = 0;
  const errors: ReconcileResolvedDisputeError[] = [];

  for (const record of records) {
    if (!record.releaseTxHash) continue;

    try {
      const result = await auditResolveDisputeRecipients(
        {
          depositRequestId: record.depositRequestId,
          contractId: record.contractId,
          txHash: record.releaseTxHash,
          approverAddress: record.approverAddress,
          serviceProviderAddress: record.serviceProviderAddress,
          platformAddress: record.platformAddress,
          assetCode: record.assetCode,
          assetIssuer: record.assetIssuer,
        },
        {
          db,
          fetchFn: deps.fetchFn,
          horizonUrl: deps.horizonUrl,
          retry: deps.retry,
          captureError: deps.captureError,
        },
      );
      checked += 1;
      if (!result.ok) alerts += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logStructured("warn", "escrow_resolve_recipient_audit_failed", {
        depositRequestId: record.depositRequestId,
        contractId: record.contractId,
        txHash: record.releaseTxHash,
        errorMessage: message,
      });
      errors.push({
        depositRequestId: record.depositRequestId,
        contractId: record.contractId,
        txHash: record.releaseTxHash,
        message,
      });
    }
  }

  return { checked, alerts, errors };
}
