import { createHash } from "node:crypto";

export const PAYMENT_METHODS = ["SINPE", "CARD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const FEE_ABSORPTION_POLICIES = ["HOST_ABSORBS", "GUEST_PAYS", "PLATFORM_ABSORBS"] as const;
export type FeeAbsorptionPolicy = (typeof FEE_ABSORPTION_POLICIES)[number];

export type EstimateFeesInput = { amountUsd: number; method: PaymentMethod; policy?: FeeAbsorptionPolicy };
export type FeeEstimate = {
  method: PaymentMethod;
  policy: FeeAbsorptionPolicy;
  grossAmount: number;
  feeAmount: number;
  netUsdcAmount: number;
  guestChargedAmount: number;
  hostFeeAmount: number;
};

export type CreateDepositIntentInput = EstimateFeesInput & {
  depositRequestId: string;
  guestPublicKey?: string;
  idempotencyKey?: string;
};
export type DepositIntent = {
  intentId: string;
  depositRequestId: string;
  method: PaymentMethod;
  status: "PENDING_PAYMENT";
  guestPublicKey: string | null;
  feeEstimate: FeeEstimate;
  instructions: string;
  checkoutUrl?: string | null;
  mode: "simulated";
};

export type PollPaymentIntentInput = {
  paymentIntentId: string;
  providerIntentId: string | null;
  depositRequestId: string;
  amountUsd: number;
  method: string;
};
export type PollPaymentIntentResult = {
  providerIntentId: string;
  status: "PENDING" | "PROCESSING" | "CONFIRMED" | "FAILED" | "EXPIRED";
  providerStatus: string;
  usdcAmount?: number;
  errorMessage?: string | null;
  rawPayload: Record<string, unknown>;
};

export type ConfirmDepositInput = {
  intentId: string;
  depositRequestId: string;
  amountUsd: number;
  method: PaymentMethod;
  guestPublicKey: string;
};
export type ConfirmDepositResult = {
  intentId: string;
  depositRequestId: string;
  status: "CONFIRMED";
  usdcAmount: number;
  destinationPublicKey: string;
  txHash: string;
  network: "TESTNET";
  mode: "simulated";
};

export type InitiatePayoutInput = {
  depositRequestId: string;
  amountUsd: number;
  method: PaymentMethod;
  destinationPublicKey: string;
  beneficiaryReference?: string;
};
export type PayoutResult = {
  payoutId: string;
  depositRequestId: string;
  method: PaymentMethod;
  status: "COMPLETED";
  amountUsd: number;
  destinationPublicKey: string;
  settlementReference: string;
  mode: "simulated";
};

export interface PaymentRailProvider {
  readonly name: string;
  estimateFees(input: EstimateFeesInput): FeeEstimate;
  createDepositIntent(input: CreateDepositIntentInput): Promise<DepositIntent>;
  confirmDeposit(input: ConfirmDepositInput): Promise<ConfirmDepositResult>;
  initiatePayout(input: InitiatePayoutInput): Promise<PayoutResult>;
  pollStatus?(input: PollPaymentIntentInput): Promise<PollPaymentIntentResult>;
}

const roundCents = (value: number): number => Math.round(value * 100) / 100;
const shortHash = (seed: string): string => createHash("sha256").update(seed).digest("hex").slice(0, 16);

function assertPositiveAmount(amountUsd: number): void {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) throw new Error("amountUsd must be a finite positive number.");
}

export class TestnetMockRailProvider implements PaymentRailProvider {
  readonly name = "testnet-mock-rail";

  estimateFees({ amountUsd, method, policy = "HOST_ABSORBS" }: EstimateFeesInput): FeeEstimate {
    assertPositiveAmount(amountUsd);
    const grossAmount = roundCents(amountUsd);
    const feeAmount = method === "SINPE" ? 0 : roundCents(grossAmount * 0.029 + 0.3);
    const guestChargedAmount = policy === "GUEST_PAYS" ? roundCents(grossAmount + feeAmount) : grossAmount;
    const hostFeeAmount = policy === "HOST_ABSORBS" ? feeAmount : 0;
    return { method, policy, grossAmount, feeAmount, netUsdcAmount: grossAmount, guestChargedAmount, hostFeeAmount };
  }

  async createDepositIntent(input: CreateDepositIntentInput): Promise<DepositIntent> {
    const feeEstimate = this.estimateFees(input);
    const seed = input.idempotencyKey
      ? `${input.depositRequestId}:${input.method}:${feeEstimate.grossAmount}:${feeEstimate.policy}:${input.idempotencyKey}`
      : `${input.depositRequestId}:${input.method}:${feeEstimate.grossAmount}:${feeEstimate.policy}`;
    const intentId = `intent_${shortHash(seed)}`;
    const instructions =
      input.method === "SINPE"
        ? `Simulated SINPE Movil transfer of $${feeEstimate.guestChargedAmount.toFixed(2)} USD equivalent using reference ${intentId}.`
        : `Simulated card checkout for $${feeEstimate.guestChargedAmount.toFixed(2)} USD (${intentId}).`;

    return {
      intentId,
      depositRequestId: input.depositRequestId,
      method: input.method,
      status: "PENDING_PAYMENT",
      guestPublicKey: input.guestPublicKey ?? null,
      feeEstimate,
      instructions,
      checkoutUrl: null,
      mode: "simulated",
    };
  }

  async pollStatus(input: PollPaymentIntentInput): Promise<PollPaymentIntentResult> {
    assertPositiveAmount(input.amountUsd);
    const providerIntentId =
      input.providerIntentId ?? `intent_${shortHash(`${input.depositRequestId}:${input.method}`)}`;
    return {
      providerIntentId,
      status: "CONFIRMED",
      providerStatus: "simulated_confirmed",
      usdcAmount: roundCents(input.amountUsd),
      errorMessage: null,
      rawPayload: {
        providerIntentId,
        depositRequestId: input.depositRequestId,
        method: input.method,
        status: "CONFIRMED",
        mode: "simulated",
      },
    };
  }

  async confirmDeposit(input: ConfirmDepositInput): Promise<ConfirmDepositResult> {
    assertPositiveAmount(input.amountUsd);
    if (!input.guestPublicKey.trim()) throw new Error("guestPublicKey is required for USDC delivery.");
    const usdcAmount = roundCents(input.amountUsd);
    const txHash = `sim_usdc_${shortHash(`${input.intentId}:${input.guestPublicKey}:${usdcAmount}`)}`;
    return {
      intentId: input.intentId,
      depositRequestId: input.depositRequestId,
      status: "CONFIRMED",
      usdcAmount,
      destinationPublicKey: input.guestPublicKey,
      txHash,
      network: "TESTNET",
      mode: "simulated",
    };
  }

  async initiatePayout(input: InitiatePayoutInput): Promise<PayoutResult> {
    assertPositiveAmount(input.amountUsd);
    if (!input.destinationPublicKey.trim()) throw new Error("destinationPublicKey is required for off-ramp payout.");
    const amountUsd = roundCents(input.amountUsd);
    const payoutId = `payout_${shortHash(`${input.depositRequestId}:${input.method}:${input.destinationPublicKey}:${amountUsd}`)}`;
    const settlementReference = input.beneficiaryReference?.trim() || `ref_${shortHash(payoutId)}`;
    return {
      payoutId,
      depositRequestId: input.depositRequestId,
      method: input.method,
      status: "COMPLETED",
      amountUsd,
      destinationPublicKey: input.destinationPublicKey,
      settlementReference,
      mode: "simulated",
    };
  }
}

let cachedProvider: PaymentRailProvider | null = null;

export function getPaymentRailProvider(): PaymentRailProvider {
  if (!cachedProvider) cachedProvider = new TestnetMockRailProvider();
  return cachedProvider;
}
