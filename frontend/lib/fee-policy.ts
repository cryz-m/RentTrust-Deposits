import { computeEscrowFees, type EscrowFeeBreakdown } from "./escrow-fees.ts";

const MICRO = 1_000_000;
const round6 = (n: number) => Math.round(n * MICRO) / MICRO;
const roundCents = (n: number) => Math.round(n * 100) / 100;

export const DEFAULT_PLATFORM_FEE_PERCENT = 1;
export const CANCELLATION_REFUND_MIN_DAYS = 2;
export const CANCELLATION_REFUND_MIN_HOURS = CANCELLATION_REFUND_MIN_DAYS * 24;

export const FX_SETTLEMENT_NOTICE =
  "Conversión al tipo de cambio vigente al momento de la liquidación.";

export type PolicyPaymentMethod = "SINPE" | "CARD";

export interface OnRampFeeBreakdown {
  method: PolicyPaymentMethod;
  onRampFee: number;
  guestOnRampShare: number;
  hostOnRampShare: number;
  /** Discount saved when choosing SINPE instead of CARD. */
  sinpeSavings: number;
}

export interface PolicySettlementBreakdown {
  depositGross: number;
  hostGross: number;
  guestGross: number;
  escrowFees: EscrowFeeBreakdown;
  totalEscrowFees: number;
  /** 50/50 split of escrow fees (platform + Trustless Work 0.3%). */
  guestEscrowFeeShare: number;
  hostEscrowFeeShare: number;
  /** On-ramp fee breakdown (SINPE discounted to $0 vs CARD 2.9% + $0.30, split 50/50). */
  onRamp: OnRampFeeBreakdown;
  /** Net receivable by guest under the 50/50 policy (after guest's 50% escrow fee share). */
  guestNet: number;
  /** Net receivable by host under the 50/50 policy (after host's 50% escrow fee share). */
  hostNet: number;
  /** What leaves the escrow contract on-chain in total (depositGross - totalEscrowFees). */
  escrowNet: number;
  /** Fee share owed separately by host when hostGross < hostEscrowFeeShare (e.g. full refund). */
  hostFeeReceivable: number;
  /** Fee share owed separately by guest when guestGross < guestEscrowFeeShare (e.g. full retention). */
  guestFeeReceivable: number;
  fxNotice: string;
}

export interface CancellationPolicyResult {
  refundable: boolean;
  minDaysBeforeCheckIn: number;
  hoursUntilCheckIn: number;
  recipient: "GUEST" | "HOST";
  ivaApplicable: boolean;
  reason: string;
}

/**
 * On-ramp fee estimate with SINPE discount vs CARD (2.9% + $0.30), split 50/50 between guest and host.
 */
export function computeOnRampFee(
  grossAmount: number,
  method: PolicyPaymentMethod = "SINPE",
): OnRampFeeBreakdown {
  const safeGross = Math.max(0, Number(grossAmount) || 0);
  const cardFee = safeGross > 0 ? roundCents(safeGross * 0.029 + 0.3) : 0;
  const onRampFee = method === "SINPE" ? 0 : cardFee;
  const guestOnRampShare = roundCents(onRampFee / 2);
  const hostOnRampShare = roundCents(onRampFee - guestOnRampShare);
  return {
    method,
    onRampFee,
    guestOnRampShare,
    hostOnRampShare,
    sinpeSavings: method === "SINPE" ? cardFee : 0,
  };
}

/**
 * Single source of truth for RentTrust's 50/50 fee policy across server, receipts, emails, and UI.
 *
 * - Escrow fees (platformFee% + 0.3% Trustless Work) are ALWAYS split 50% guest / 50% host.
 * - On-ramp fees (SINPE $0 discount vs CARD 2.9% + $0.30) are split 50% guest / 50% host.
 * - Stellar network gas is absorbed 100% by RentTrust.
 */
export function computePolicySettlement(input: {
  depositGross: number;
  retainedGross?: number;
  platformFeePercent?: number;
  method?: PolicyPaymentMethod;
}): PolicySettlementBreakdown {
  const depositGross = Math.max(0, Number(input.depositGross) || 0);
  const hostGross = Math.min(depositGross, Math.max(0, Number(input.retainedGross) || 0));
  const guestGross = round6(depositGross - hostGross);
  const platformFeePercent = input.platformFeePercent ?? DEFAULT_PLATFORM_FEE_PERCENT;
  const escrowFees = computeEscrowFees(depositGross, platformFeePercent);
  const totalEscrowFees = round6(escrowFees.platformFee + escrowFees.trustlessWorkFee);

  const guestEscrowFeeShare = round6(totalEscrowFees / 2);
  const hostEscrowFeeShare = round6(totalEscrowFees - guestEscrowFeeShare);

  const guestNet = round6(Math.max(0, guestGross - guestEscrowFeeShare));
  const hostNet = round6(Math.max(0, hostGross - hostEscrowFeeShare));

  const guestFeeReceivable = round6(Math.max(0, guestEscrowFeeShare - guestGross));
  const hostFeeReceivable = round6(Math.max(0, hostEscrowFeeShare - hostGross));

  const onRamp = computeOnRampFee(depositGross, input.method ?? "SINPE");

  return {
    depositGross,
    hostGross,
    guestGross,
    escrowFees,
    totalEscrowFees,
    guestEscrowFeeShare,
    hostEscrowFeeShare,
    onRamp,
    guestNet,
    hostNet,
    escrowNet: escrowFees.net,
    hostFeeReceivable,
    guestFeeReceivable,
    fxNotice: FX_SETTLEMENT_NOTICE,
  };
}

/**
 * Evaluates pre-check-in cancellation eligibility:
 * - >= 2 days (48h) before check-in: refundable to guest (not subject to IVA).
 * - <= 1 day (< 48h) before check-in: non-refundable, forfeited to host (subject to 13% IVA in CR).
 */
export function evaluateCancellationPolicy(input: {
  checkInAt: Date | string;
  now?: Date;
}): CancellationPolicyResult {
  const checkInDate = input.checkInAt instanceof Date ? input.checkInAt : new Date(input.checkInAt);
  const now = input.now ?? new Date();
  const hoursUntilCheckIn = (checkInDate.getTime() - now.getTime()) / 3_600_000;
  const refundable = hoursUntilCheckIn >= CANCELLATION_REFUND_MIN_HOURS;

  return {
    refundable,
    minDaysBeforeCheckIn: CANCELLATION_REFUND_MIN_DAYS,
    hoursUntilCheckIn,
    recipient: refundable ? "GUEST" : "HOST",
    ivaApplicable: !refundable,
    reason: refundable
      ? "Cancelación con 2 o más días de anticipación: depósito reembolsable al huésped (fees 50/50)."
      : "Cancelación con 1 día o menos de anticipación: depósito no reembolsable, retenido a favor del anfitrión (sujeto a 13% IVA).",
  };
}
