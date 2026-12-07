import { createHash } from "node:crypto";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";

/**
 * Trustless Work v1 REST client (single-release escrows).
 * Payload shapes follow https://dev.api.trustlesswork.com/docs-json and the TW docs
 * (https://docs.trustlesswork.com/trustless-work/ai/mcp). Every write endpoint returns an
 * `unsignedTransaction`; the caller signs it and submits it with `sendTransaction`.
 */

export interface EscrowRoles {
  approver: string;
  serviceProvider: string;
  releaseSigner: string;
  disputeResolver: string;
  platformAddress: string;
  receiver: string;
}

export interface DeployEscrowInput {
  depositId: string;
  signer: string;
  engagementId: string;
  title: string;
  description: string;
  amount: number;
  roles: EscrowRoles;
  milestoneDescription?: string;
}

type ContractRef = { depositId: string; contractId: string };
export type FundEscrowInput = ContractRef & { signer: string; amount: number };
export type ApproveMilestoneInput = ContractRef & { approver: string; milestoneIndex?: number };
export type ChangeMilestoneStatusInput = ContractRef & { serviceProvider: string; newStatus: string; newEvidence: string; milestoneIndex?: number };
export type ReleaseFundsInput = ContractRef & { releaseSigner: string };
export type StartDisputeInput = ContractRef & { signer: string };
export type Distribution = { address: string; amount: number };
export type ResolveDisputeInput = ContractRef & { disputeResolver: string; distributions: Distribution[] };
export type SendTransactionInput = { depositId: string; operation: string; signedXdr: string };

export interface UnsignedTransactionResponse {
  mode: "live" | "simulated";
  unsignedTransaction: string;
}
export interface SentTransactionResponse {
  mode: "live" | "simulated";
  txHash: string;
  contractId: string | null;
}
export interface EscrowState {
  mode: "live" | "simulated";
  contractId: string;
  balance: number | null;
  flags: { disputed: boolean; released: boolean; resolved: boolean };
}

export interface TrustlessWorkClientConfig {
  apiUrl?: string;
  apiKey?: string;
  platformFeePercent?: number;
  usdcIssuer?: string;
  fetchFn?: typeof fetch;
  retryDelayMs?: number;
}

export class TrustlessWorkApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  constructor(message: string, opts: { status: number; code: string; retryable: boolean }) {
    super(message);
    this.name = "TrustlessWorkApiError";
    this.status = opts.status;
    this.code = opts.code;
    this.retryable = opts.retryable;
  }
}

const DEFAULT_API_URL = "https://dev.api.trustlesswork.com";
const DEFAULT_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
/** Trustless Work protocol fee, deducted on-chain at release/resolution. */
export const TRUSTLESS_WORK_FEE_PERCENT = 0.3;
const MAX_RETRIES = 2;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const hexHash = (seed: string, len: number) => createHash("sha256").update(seed).digest("hex").slice(0, len);

export class TrustlessWorkClient {
  private readonly config: TrustlessWorkClientConfig;
  constructor(config: TrustlessWorkClientConfig = {}) {
    this.config = config;
  }

  private get apiUrl() {
    return (this.config.apiUrl ?? process.env.TRUSTLESS_WORK_API_URL ?? DEFAULT_API_URL).replace(/\/+$/, "");
  }
  private get apiKey() {
    return this.config.apiKey ?? process.env.TRUSTLESS_WORK_API_KEY ?? "";
  }
  /** Percent (1 = 1%), as the API expects. Must be within [0, 99]. */
  get platformFeePercent(): number {
    const value = this.config.platformFeePercent ?? Number(process.env.TRUSTLESS_WORK_PLATFORM_FEE_PERCENT ?? 1);
    if (!Number.isFinite(value) || value < 0 || value > 99) throw new Error("TRUSTLESS_WORK_PLATFORM_FEE_PERCENT must be between 0 and 99.");
    return value;
  }
  get usdcIssuer(): string {
    return this.config.usdcIssuer ?? (process.env.STELLAR_USDC_ASSET_ISSUER?.trim() || process.env.STELLAR_USDC_ISSUER?.trim() || DEFAULT_USDC_ISSUER);
  }

  isSimulated(): boolean {
    const simulated = !this.config.fetchFn && (!this.apiKey || this.apiKey.startsWith("replace-with-"));
    if (simulated && process.env.NODE_ENV === "production") {
      throw new TrustlessWorkApiError("TRUSTLESS_WORK_API_KEY is not configured; simulated escrows are not allowed in production.", { status: 503, code: "TW_NOT_CONFIGURED", retryable: false });
    }
    return simulated;
  }

  /**
   * Local stand-in for the API (dev/tests only). Builds a real, signable Stellar envelope whose source
   * is the required signer, so signature checks and fee-bumps run exactly as in live mode.
   */
  private simulateUnsigned(depositId: string, operation: string, signer: string): UnsignedTransactionResponse {
    const tx = new TransactionBuilder(new Account(Keypair.fromPublicKey(signer).publicKey(), "0"), { fee: "100", networkPassphrase: process.env.STELLAR_NETWORK_PASSPHRASE?.trim() || Networks.TESTNET })
      .addOperation(Operation.manageData({ name: `tw:${operation}`.slice(0, 64), value: depositId.slice(0, 64) }))
      .setTimeout(300)
      .build();
    return { mode: "simulated", unsignedTransaction: tx.toXDR() };
  }

  private async request<T extends Record<string, unknown>>(depositId: string, op: string, method: "GET" | "POST", path: string, body?: Record<string, unknown>): Promise<T> {
    const fetchImpl = this.config.fetchFn ?? fetch;
    const retryDelayMs = this.config.retryDelayMs ?? 150;
    const headers = { "Content-Type": "application/json", "x-api-key": this.apiKey, "Idempotency-Key": `rt:${depositId}:${op}` };

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      let res: Response;
      try {
        res = await fetchImpl(`${this.apiUrl}${path}`, { method, headers, body: method === "POST" ? JSON.stringify(body) : undefined });
      } catch (error) {
        // Only transport failures land here. Reads and unsigned-transaction requests are safe to
        // replay; a submission that reached the service may already have applied even though this
        // request failed, and the deterministic Idempotency-Key does not settle the ledger outcome.
        // Submission callers must reconcile a failed call by looking up the hash they already know
        // (see `executeEscrowTx`), never by assuming the operation did not apply.
        const message = error instanceof Error ? error.message : String(error);
        if (attempt < MAX_RETRIES) {
          await sleep(retryDelayMs * 2 ** attempt);
          continue;
        }
        throw new TrustlessWorkApiError(`Trustless Work ${op} network error: ${message}`, { status: 503, code: "NETWORK_ERROR", retryable: true });
      }
      const payload = (await res.json().catch(() => ({}))) as T & { message?: unknown; code?: unknown; status?: unknown };
      if (res.ok && payload.status !== "FAILED") return payload;
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < MAX_RETRIES) {
        await sleep(retryDelayMs * 2 ** attempt);
        continue;
      }
      throw new TrustlessWorkApiError(String(payload.message ?? `Trustless Work ${op} failed (${res.status})`), {
        status: res.ok ? 502 : res.status,
        code: String(payload.code ?? `HTTP_${res.status}`),
        retryable,
      });
    }
    throw new TrustlessWorkApiError(`Trustless Work ${op} exhausted retries`, { status: 503, code: "RETRY_EXHAUSTED", retryable: true });
  }

  private async unsigned(depositId: string, op: string, path: string, body: Record<string, unknown>, signer: string): Promise<UnsignedTransactionResponse> {
    if (this.isSimulated()) return this.simulateUnsigned(depositId, op, signer);
    const payload = await this.request<{ unsignedTransaction?: unknown }>(depositId, op, "POST", path, body);
    if (typeof payload.unsignedTransaction !== "string" || !payload.unsignedTransaction) {
      throw new TrustlessWorkApiError(`Trustless Work ${op} returned no unsignedTransaction`, { status: 502, code: "MISSING_XDR", retryable: false });
    }
    return { mode: "live", unsignedTransaction: payload.unsignedTransaction };
  }

  deployEscrow(input: DeployEscrowInput) {
    return this.unsigned(input.depositId, "deployEscrow", "/deployer/single-release", {
      signer: input.signer,
      engagementId: input.engagementId,
      title: input.title,
      description: input.description,
      roles: input.roles,
      amount: input.amount,
      platformFee: this.platformFeePercent,
      milestones: [{ description: input.milestoneDescription ?? "Checkout inspection passed" }],
      trustline: { address: this.usdcIssuer, symbol: "USDC" },
    }, input.signer);
  }
  fundEscrow(input: FundEscrowInput) {
    return this.unsigned(input.depositId, "fundEscrow", "/escrow/single-release/fund-escrow", { contractId: input.contractId, signer: input.signer, amount: input.amount }, input.signer);
  }
  changeMilestoneStatus(input: ChangeMilestoneStatusInput) {
    return this.unsigned(input.depositId, "changeMilestoneStatus", "/escrow/single-release/change-milestone-status", {
      contractId: input.contractId, milestoneIndex: String(input.milestoneIndex ?? 0), newEvidence: input.newEvidence, newStatus: input.newStatus, serviceProvider: input.serviceProvider,
    }, input.serviceProvider);
  }
  approveMilestone(input: ApproveMilestoneInput) {
    return this.unsigned(input.depositId, "approveMilestone", "/escrow/single-release/approve-milestone", {
      contractId: input.contractId, milestoneIndex: String(input.milestoneIndex ?? 0), approver: input.approver,
    }, input.approver);
  }
  releaseFunds(input: ReleaseFundsInput) {
    return this.unsigned(input.depositId, "releaseFunds", "/escrow/single-release/release-funds", { contractId: input.contractId, releaseSigner: input.releaseSigner }, input.releaseSigner);
  }
  startDispute(input: StartDisputeInput) {
    return this.unsigned(input.depositId, "startDispute", "/escrow/single-release/dispute-escrow", { contractId: input.contractId, signer: input.signer }, input.signer);
  }
  resolveDispute(input: ResolveDisputeInput) {
    if (input.distributions.length === 0) throw new Error("Resolve needs at least one distribution.");
    if (input.distributions.some((d) => !(d.amount > 0))) throw new Error("Every distribution amount must be greater than zero.");
    return this.unsigned(input.depositId, "resolveDispute", "/escrow/single-release/resolve-dispute", {
      contractId: input.contractId, disputeResolver: input.disputeResolver, distributions: input.distributions,
    }, input.disputeResolver);
  }

  /** Submits a signed (optionally fee-bumped) envelope. The hash is the envelope's own network hash. */
  async sendTransaction(input: SendTransactionInput & { txHash: string }): Promise<SentTransactionResponse> {
    if (this.isSimulated()) {
      return { mode: "simulated", txHash: input.txHash, contractId: input.operation === "deployEscrow" ? `C${hexHash(`contract:${input.depositId}`, 55).toUpperCase()}` : null };
    }
    const payload = await this.request<{ contractId?: unknown }>(input.depositId, `send:${input.operation}`, "POST", "/helper/send-transaction", { signedXdr: input.signedXdr });
    return { mode: "live", txHash: input.txHash, contractId: typeof payload.contractId === "string" ? payload.contractId : null };
  }

  async getEscrow(input: ContractRef): Promise<EscrowState> {
    if (this.isSimulated()) return { mode: "simulated", contractId: input.contractId, balance: null, flags: { disputed: false, released: false, resolved: false } };
    // TW v1 validates this query as an array: `contractIds=C...` fails with "contractIds must be an array".
    const params = new URLSearchParams({ "contractIds[]": input.contractId, validateOnChain: "true" });
    const payload = await this.request<Record<string, unknown>>(input.depositId, "getEscrow", "GET", `/helper/get-escrow-by-contract-ids?${params.toString()}`);
    const list = Array.isArray(payload) ? payload : [];
    const escrow = (list.find((e: { contractId?: string }) => e?.contractId === input.contractId) ?? list[0]) as
      | { balance?: unknown; flags?: { disputed?: boolean; released?: boolean; resolved?: boolean } }
      | undefined;
    if (!escrow) throw new TrustlessWorkApiError("Escrow not found", { status: 404, code: "ESCROW_NOT_FOUND", retryable: false });
    // Number(null) is 0: a missing balance must stay unknown, never read as an empty escrow.
    const raw = escrow.balance;
    const balance = raw === null || raw === undefined || raw === "" ? Number.NaN : Number(raw);
    return {
      mode: "live",
      contractId: input.contractId,
      balance: Number.isFinite(balance) ? balance : null,
      flags: { disputed: Boolean(escrow.flags?.disputed), released: Boolean(escrow.flags?.released), resolved: Boolean(escrow.flags?.resolved) },
    };
  }
}

export const trustlessWork = new TrustlessWorkClient();
