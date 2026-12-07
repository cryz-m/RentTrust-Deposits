import { TRUSTLESS_WORK_FEE_PERCENT } from "./trustless-work.ts";

const MICRO = 1_000_000;
const floor6 = (n: number) => Math.floor(Math.round(n * MICRO * 1e3) / 1e3) / MICRO;

export type EscrowFeeBreakdown = {
  gross: number;
  platformFeePercent: number;
  platformFee: number;
  trustlessWorkFee: number;
  /** What actually leaves the escrow to the parties after on-chain fees. */
  net: number;
};

/** Fees Trustless Work deducts on-chain at release/resolution: platformFee% + 0.3% protocol fee. */
export function computeEscrowFees(gross: number, platformFeePercent: number): EscrowFeeBreakdown {
  if (!Number.isFinite(gross) || gross < 0) throw new Error("Gross amount must be a non-negative number.");
  const platformFee = floor6((gross * platformFeePercent) / 100);
  const trustlessWorkFee = floor6((gross * TRUSTLESS_WORK_FEE_PERCENT) / 100);
  return { gross, platformFeePercent, platformFee, trustlessWorkFee, net: floor6(gross - platformFee - trustlessWorkFee) };
}

/**
 * Splits the distributable (post-fee) balance between host and guest in proportion to the agreed
 * gross split. v1 resolve-dispute requires the distributions to total the post-fee balance.
 */
export function splitDistributable(input: { balance: number; platformFeePercent: number; hostGross: number; depositGross: number }) {
  if (!(input.depositGross > 0)) throw new Error("Deposit amount must be greater than zero.");
  if (input.hostGross < 0 || input.hostGross > input.depositGross) throw new Error("Host share must be between 0 and the deposit amount.");
  const { net } = computeEscrowFees(input.balance, input.platformFeePercent);
  const hostNet = floor6((net * input.hostGross) / input.depositGross);
  return { distributable: net, hostNet, guestNet: floor6(net - hostNet) };
}
