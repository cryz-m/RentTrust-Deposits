import { createHash } from "node:crypto";
import { isProductionOrMainnet } from "../compliance/screening.ts";

export const PAYMENT_METHODS = ["SINPE", "CARD"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const FEE_ABSORPTION_POLICIES = ["HOST_ABSORBS", "GUEST_PAYS", "PLATFORM_ABSORBS", "SPLIT_50_50"] as const;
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

export type CreateDepositIntentInput = EstimateFeesInput & { depositRequestId: string; guestPublicKey?: string };
export type DepositIntent = {
  intentId: string;
  depositRequestId: string;
  method: PaymentMethod;
  status: "PENDING_PAYMENT";
  guestPublicKey: string | null;
  feeEstimate: FeeEstimate;
  instructions: string;
  mode: "simulated";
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
    const guestChargedAmount =
      policy === "GUEST_PAYS"
        ? roundCents(grossAmount + feeAmount)
        : policy === "SPLIT_50_50"
          ? roundCents(grossAmount + feeAmount / 2)
          : grossAmount;
    const hostFeeAmount =
      policy === "HOST_ABSORBS"
        ? feeAmount
        : policy === "SPLIT_50_50"
          ? roundCents(feeAmount - roundCents(feeAmount / 2))
          : 0;
    return { method, policy, grossAmount, feeAmount, netUsdcAmount: grossAmount, guestChargedAmount, hostFeeAmount };
  }

  async createDepositIntent(input: CreateDepositIntentInput): Promise<DepositIntent> {
    const feeEstimate = this.estimateFees(input);
    const intentId = `intent_${shortHash(`${input.depositRequestId}:${input.method}:${feeEstimate.grossAmount}:${feeEstimate.policy}`)}`;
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
      mode: "simulated",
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

export const PAYMENT_RAIL_NOT_CONFIGURED = "PAYMENT_RAIL_NOT_CONFIGURED";
export const MOCK_RAIL = "mock";
export const PAYMENT_RAIL_MODES = ["mock", "sandbox", "live"] as const;

export class PaymentRailConfigurationError extends Error {
  readonly code = PAYMENT_RAIL_NOT_CONFIGURED;
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = "PaymentRailConfigurationError";
  }
}

export type PaymentRailMode = typeof MOCK_RAIL | "not-configured";

/**
 * Which rail this environment may use, without building it. `PAYMENT_RAIL_MODE`
 * is `mock`, `sandbox` or `live`.
 * - Production (`APP_ENV`/`NODE_ENV` production or mainnet): no live rail is
 *   implemented yet, so every value is refused.
 * - Outside production only `mock` is implemented; `sandbox`, `live` and unknown
 *   values are refused until a provider exists.
 * - A deployed non-production build (`NODE_ENV=production`, e.g. staging on
 *   Testnet) must opt in with `PAYMENT_RAIL_MODE=mock`.
 * - Local development and tests default to the mock.
 */
export function resolvePaymentRailMode(env: Record<string, string | undefined> = process.env): PaymentRailMode {
  const configured = env.PAYMENT_RAIL_MODE?.trim().toLowerCase() || null;
  if (isProductionOrMainnet(env)) return "not-configured";
  if (configured === MOCK_RAIL) return MOCK_RAIL;
  if (configured) return "not-configured";
  return env.NODE_ENV === "production" ? "not-configured" : MOCK_RAIL;
}

let cachedProvider: PaymentRailProvider | null = null;

export function getPaymentRailProvider(env: Record<string, string | undefined> = process.env): PaymentRailProvider {
  if (resolvePaymentRailMode(env) !== MOCK_RAIL) {
    throw new PaymentRailConfigurationError(
      isProductionOrMainnet(env)
        ? "No live payment rail is configured; simulated payouts are not allowed in production."
        : `Payment rail is not configured; set PAYMENT_RAIL_MODE=${MOCK_RAIL} to use the mock outside production.`,
    );
  }
  if (!cachedProvider) cachedProvider = new TestnetMockRailProvider();
  return cachedProvider;
}
