import { createHash } from "node:crypto";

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
  engagementId: string;
  title: string;
  description: string;
  amount: string;
  roles: EscrowRoles;
  milestoneDescription?: string;
  trustlineAddress?: string;
}

export interface EscrowActionInput {
  depositId: string;
  contractId: string;
  signer: string;
  milestoneIndex?: number;
  status?: string;
  evidence?: string;
}

export interface ResolveDisputeInput { depositId: string; contractId: string; disputeResolver: string; distributions: Record<string, string>; }
export interface GetEscrowInput { depositId: string; contractId: string; }

export interface TrustlessWorkResponse {
  mode: "live" | "simulated";
  contractId: string;
  unsignedTransaction?: string;
  signedTransaction?: string;
  txHash?: string;
  status?: string;
  raw?: unknown;
}

export interface TrustlessWorkClientConfig {
  apiUrl?: string; apiKey?: string; platformFeeBps?: number;
  disputeResolverAddress?: string; platformAddress?: string;
  fetchFn?: typeof fetch; retryDelayMs?: number;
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
  get platformFeeBps() {
    return this.config.platformFeeBps ?? Number(process.env.TRUSTLESS_WORK_PLATFORM_FEE_BPS ?? 100);
  }
  get disputeResolverAddress() {
    return this.config.disputeResolverAddress ?? process.env.TRUSTLESS_WORK_DISPUTE_RESOLVER_ADDRESS ?? "";
  }
  get platformAddress() {
    return this.config.platformAddress ?? process.env.TRUSTLESS_WORK_PLATFORM_ADDRESS ?? "";
  }

  private isSimulated() {
    return !this.config.fetchFn && (!this.apiKey || this.apiKey.startsWith("replace-with-"));
  }

  private simulate(depositId: string, operation: string, contractId?: string): TrustlessWorkResponse {
    const xdr = Buffer.from(`sim-xdr:${operation}:${depositId}`).toString("base64");
    return {
      mode: "simulated",
      contractId: contractId ?? `C${hexHash(`contract:${depositId}`, 55).toUpperCase()}`,
      unsignedTransaction: xdr,
      signedTransaction: xdr,
      txHash: hexHash(`tx:${depositId}:${operation}`, 64),
      status: operation === "getEscrow" ? "FUNDED" : "SIMULATED",
    };
  }

  private async request(
    depositId: string,
    op: string,
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<TrustlessWorkResponse> {
    if (this.isSimulated()) {
      return this.simulate(depositId, op, (body as { contractId?: string } | undefined)?.contractId);
    }
    const fetchImpl = this.config.fetchFn ?? fetch;
    const retryDelayMs = this.config.retryDelayMs ?? 150;
    const headers = {
      "Content-Type": "application/json",
      "x-api-key": this.apiKey,
      "Idempotency-Key": `rt:${depositId}:${op}`,
    };

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const res = await fetchImpl(`${this.apiUrl}${path}`, {
        method,
        headers,
        body: method === "POST" ? JSON.stringify(body) : undefined,
      });
      const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok) {
        return {
          mode: "live",
          contractId: String(payload.contractId ?? (body as { contractId?: string } | undefined)?.contractId ?? ""),
          unsignedTransaction: typeof payload.unsignedTransaction === "string" ? payload.unsignedTransaction : undefined,
          signedTransaction: typeof payload.signedTransaction === "string" ? payload.signedTransaction : undefined,
          txHash: typeof payload.txHash === "string" ? payload.txHash : undefined,
          status: typeof payload.status === "string" ? payload.status : undefined,
          raw: payload,
        };
      }
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < MAX_RETRIES) {
        await sleep(retryDelayMs * 2 ** attempt);
        continue;
      }
      throw new TrustlessWorkApiError(String(payload.message ?? `Trustless Work ${op} failed (${res.status})`), {
        status: res.status,
        code: String(payload.code ?? `HTTP_${res.status}`),
        retryable,
      });
    }
    throw new TrustlessWorkApiError(`Trustless Work ${op} exhausted retries`, {
      status: 503,
      code: "RETRY_EXHAUSTED",
      retryable: true,
    });
  }

  deployEscrow(input: DeployEscrowInput) {
    return this.request(input.depositId, "deployEscrow", "POST", "/deployer/single-release", {
      engagementId: input.engagementId,
      title: input.title,
      description: input.description,
      amount: input.amount,
      platformFee: this.platformFeeBps,
      roles: input.roles,
      milestones: [{ description: input.milestoneDescription ?? "Checkout inspection passed" }],
      trustline: input.trustlineAddress ? { address: input.trustlineAddress } : undefined,
    });
  }
  fundEscrow(input: EscrowActionInput) {
    return this.request(input.depositId, "fundEscrow", "POST", "/escrow/single-release/fund-escrow", input);
  }
  changeMilestoneStatus(input: EscrowActionInput) {
    return this.request(input.depositId, "changeMilestoneStatus", "POST", "/escrow/single-release/change-milestone-status", input);
  }
  approveMilestone(input: EscrowActionInput) {
    return this.request(input.depositId, "approveMilestone", "POST", "/escrow/single-release/approve-milestone", input);
  }
  releaseFunds(input: EscrowActionInput) {
    return this.request(input.depositId, "releaseFunds", "POST", "/escrow/single-release/release-funds", input);
  }
  startDispute(input: EscrowActionInput) {
    return this.request(input.depositId, "startDispute", "POST", "/escrow/single-release/dispute-escrow", input);
  }
  resolveDispute(input: ResolveDisputeInput) {
    return this.request(input.depositId, "resolveDispute", "POST", "/escrow/single-release/resolve-dispute", input);
  }
  getEscrow(input: GetEscrowInput) {
    return this.request(input.depositId, "getEscrow", "GET", `/escrow/single-release/get-escrow-by-contract-ids?contractIds=${encodeURIComponent(input.contractId)}`);
  }
}

export const trustlessWork = new TrustlessWorkClient();
