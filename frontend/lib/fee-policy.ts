import { computeEscrowFees, type EscrowFeeBreakdown } from "./escrow-fees.ts";

const MICRO = 1_000_000;
const round6 = (n: number) => Math.round(n * MICRO) / MICRO;
const roundCents = (n: number) => Math.round(n * 100) / 100;
const floor6 = (n: number) => Math.floor(Math.round(n * MICRO * 1e3) / 1e3) / MICRO;
const ceil6 = (n: number) => Math.ceil(Math.round(n * MICRO * 1e3) / 1e3) / MICRO;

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

export interface OnChainPolicySplit {
  policy: PolicySettlementBreakdown;
  /** Post-fee amount the escrow contract pays out in total. */
  distributable: number;
  /** Gross on-chain allocations; they sum the escrow balance exactly (fees are deducted on-chain). */
  hostDistribution: number;
  guestDistribution: number;
  /** What each party actually receives from the escrow contract after on-chain fees. */
  hostNet: number;
  guestNet: number;
  /** Amount RentTrust advances off-chain so each party receives its 50/50 policy net. */
  hostTopUp: number;
  guestTopUp: number;
  /** Total each party is paid (escrow net + RentTrust advance) — equals the policy net shown on receipts. */
  hostPayoutAmount: number;
  guestPayoutAmount: number;
  /** Fee share RentTrust advanced and must collect from each party. */
  hostFeeReceivable: number;
  guestFeeReceivable: number;
}

export type CancellationActorRole = "GUEST" | "HOST" | "ADMIN_MEDIATOR";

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
 * Maps the 50/50 policy onto an escrow resolution.
 *
 * Trustless Work deducts fees on-chain in proportion to each gross allocation, so the allocations are
 * chosen to make each party's on-chain net match its 50/50 policy net. When a party's gross is smaller
 * than its fee share (e.g. a full release leaves the host with nothing), the escrow cannot cover the
 * other party's 50/50 net: RentTrust advances that shortfall off-chain and records a receivable
 * against the party whose fee share was not covered.
 */
export function computeOnChainPolicySplit(input: {
  balance: number;
  depositGross: number;
  hostGross: number;
  platformFeePercent: number;
}): OnChainPolicySplit {
  if (!(input.depositGross > 0)) throw new Error("Deposit amount must be greater than zero.");
  if (input.hostGross < 0 || input.hostGross > input.depositGross) throw new Error("Host share must be between 0 and the deposit amount.");
  if (!(input.balance > 0)) throw new Error("Escrow balance must be greater than zero.");

  const settledHostGross =
    input.balance === input.depositGross
      ? input.hostGross
      : round6((input.balance * input.hostGross) / input.depositGross);
  const policy = computePolicySettlement({
    depositGross: input.balance,
    retainedGross: settledHostGross,
    platformFeePercent: input.platformFeePercent,
  });
  const { net: distributable } = computeEscrowFees(input.balance, input.platformFeePercent);

  // On-chain targets: each party's policy net minus the counterpart's uncovered fee share.
  const hostTarget = Math.max(0, policy.hostNet - policy.guestFeeReceivable);
  const guestTarget = Math.max(0, policy.guestNet - policy.hostFeeReceivable);
  const totalTarget = hostTarget + guestTarget;
  // Rounded up so the on-chain net (floored) lands exactly on the 6-decimal target instead of 1 micro below.
  const hostDistribution = totalTarget > 0 ? Math.min(input.balance, ceil6((input.balance * hostTarget) / totalTarget)) : 0;
  // Allocations must sum the balance exactly at Stellar's 7-decimal precision; the guest absorbs the remainder.
  const guestDistribution = Math.round((input.balance - hostDistribution) * 1e7) / 1e7;
  const hostNet = floor6((distributable * hostDistribution) / input.balance);
  const guestNet = floor6(distributable - hostNet);

  const hostTopUp = policy.guestFeeReceivable;
  const guestTopUp = policy.hostFeeReceivable;
  return {
    policy,
    distributable,
    hostDistribution,
    guestDistribution,
    hostNet,
    guestNet,
    hostTopUp,
    guestTopUp,
    hostPayoutAmount: round6(hostNet + hostTopUp),
    guestPayoutAmount: round6(guestNet + guestTopUp),
    hostFeeReceivable: policy.hostFeeReceivable,
    guestFeeReceivable: policy.guestFeeReceivable,
  };
}

/**
 * Evaluates pre-check-in cancellation eligibility:
 * - Cancelled by the host or a mediator: always refundable to the guest.
 * - Cancelled by the guest 48 hours or more before check-in: refundable to the guest (not subject to IVA).
 * - Cancelled by the guest less than 48 hours before check-in: non-refundable, forfeited to the host
 *   (subject to 13% IVA in CR).
 */
export function evaluateCancellationPolicy(input: {
  checkInAt: Date | string;
  cancelledBy: CancellationActorRole;
  now?: Date;
}): CancellationPolicyResult {
  const checkInDate = input.checkInAt instanceof Date ? input.checkInAt : new Date(input.checkInAt);
  if (Number.isNaN(checkInDate.getTime())) throw new Error("Invalid check-in date.");
  const now = input.now ?? new Date();
  const hoursUntilCheckIn = (checkInDate.getTime() - now.getTime()) / 3_600_000;

  if (input.cancelledBy !== "GUEST") {
    return {
      refundable: true,
      minDaysBeforeCheckIn: CANCELLATION_REFUND_MIN_DAYS,
      hoursUntilCheckIn,
      recipient: "GUEST",
      ivaApplicable: false,
      reason: "Cancelación por el anfitrión o la mediación: depósito reembolsable al huésped (fees 50/50).",
    };
  }

  const refundable = hoursUntilCheckIn >= CANCELLATION_REFUND_MIN_HOURS;

  return {
    refundable,
    minDaysBeforeCheckIn: CANCELLATION_REFUND_MIN_DAYS,
    hoursUntilCheckIn,
    recipient: refundable ? "GUEST" : "HOST",
    ivaApplicable: !refundable,
    reason: refundable
      ? "Cancelación del huésped con 48 horas o más de anticipación: depósito reembolsable al huésped (fees 50/50)."
      : "Cancelación del huésped con menos de 48 horas de anticipación: depósito no reembolsable, retenido a favor del anfitrión (sujeto a 13% IVA).",
  };
}
