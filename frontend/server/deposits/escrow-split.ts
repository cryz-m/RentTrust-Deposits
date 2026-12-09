import { computeOnChainPolicySplit } from "../../lib/fee-policy.ts";
import type { Distribution } from "../../lib/trustless-work.ts";
import { executeEscrowTx, type ResolvedEscrowTxDeps } from "./escrow-tx.ts";

type Party = { id: string; email: string };

/**
 * Splits a funded escrow between host and guest on-chain.
 * 1. Opens the dispute (signed by `opener`) unless it is already open — resolve requires it.
 * 2. Reads the live escrow balance; v1 distributions must total the current (gross) balance.
 * 3. Resolves with a `{ address, amount }[]` array signed by the platform dispute resolver; fees are
 *    deducted on-chain from those gross allocations, which follow the 50/50 fee policy.
 *
 * `hostNet`/`guestNet` are what the escrow pays on-chain. `hostPayoutAmount`/`guestPayoutAmount` add the
 * off-chain advance RentTrust makes when the escrow cannot cover a party's 50/50 net.
 */
export async function resolveEscrowSplit(
  input: {
    depositId: string;
    contractId: string;
    depositGross: number;
    hostGross: number;
    host: Party;
    guest: Party;
    alreadyDisputed: boolean;
    opener: Party;
    /** Records each signed hash before submission (escrow-operation.ts). */
    onSigned?: (txHash: string, step: string) => Promise<void>;
    /** Marks the point where an envelope may reach the network (escrow-operation.ts). */
    onSubmit?: () => Promise<void>;
    /** Steps a previous attempt already landed (escrow-operation.ts): never submitted again. */
    landedSteps?: ReadonlyMap<string, string>;
  },
  tx: ResolvedEscrowTxDeps,
) {
  const tw = tx.trustlessWork;
  // A dispute a previous attempt opened on-chain stays open: only the resolve is left.
  let disputeTxHash: string | null = input.landedSteps?.get("startDispute") ?? null;
  if (!input.alreadyDisputed && !disputeTxHash) {
    const openerAddress = await tx.ensureWallet(input.opener.id, input.opener.email);
    const disputed = await tw.startDispute({ depositId: input.depositId, contractId: input.contractId, signer: openerAddress });
    disputeTxHash = (await executeEscrowTx({ depositId: input.depositId, operation: "startDispute", tx: disputed, signer: { kind: "user", userId: input.opener.id }, onSigned: input.onSigned, onSubmit: input.onSubmit }, tx)).txHash;
  }

  const state = await tw.getEscrow({ depositId: input.depositId, contractId: input.contractId });
  // Simulated escrows have no ledger balance, so the funded gross is a deliberate test/dev stand-in.
  // Live escrows must fail closed: a missing or empty balance is unknown, never the gross amount.
  const balance = state.mode === "simulated" ? (state.balance ?? input.depositGross) : state.balance;
  if (balance == null || !(balance > 0)) throw new Error(`Escrow ${input.contractId} has no confirmed balance to distribute (mode: ${state.mode}).`);
  const split = computeOnChainPolicySplit({ balance, platformFeePercent: tw.platformFeePercent, hostGross: input.hostGross, depositGross: input.depositGross });

  const hostAddress = await tx.ensureWallet(input.host.id, input.host.email);
  const guestAddress = await tx.ensureWallet(input.guest.id, input.guest.email);
  // The API rejects zero amounts, so a party with nothing to receive is left out. Gross amounts: the
  // contract requires this array to total the current escrow balance, then deducts fees on-chain.
  const distributions: Distribution[] = [
    { address: hostAddress, amount: split.hostDistribution },
    { address: guestAddress, amount: split.guestDistribution },
  ].filter((d) => d.amount > 0);

  const resolved = await tw.resolveDispute({ depositId: input.depositId, contractId: input.contractId, disputeResolver: tx.platformPublicKey("disputeResolver"), distributions });
  const { txHash: resolveTxHash } = await executeEscrowTx({ depositId: input.depositId, operation: "resolveDispute", tx: resolved, signer: { kind: "platform", role: "disputeResolver" }, onSigned: input.onSigned, onSubmit: input.onSubmit }, tx);

  return {
    disputeTxHash,
    resolveTxHash,
    hostAddress,
    guestAddress,
    settledBalance: balance,
    hostNet: split.hostNet,
    guestNet: split.guestNet,
    hostDistribution: split.hostDistribution,
    guestDistribution: split.guestDistribution,
    hostTopUp: split.hostTopUp,
    guestTopUp: split.guestTopUp,
    hostPayoutAmount: split.hostPayoutAmount,
    guestPayoutAmount: split.guestPayoutAmount,
    hostFeeReceivable: split.hostFeeReceivable,
    guestFeeReceivable: split.guestFeeReceivable,
    feesWithheld: Math.round((balance - split.distributable) * 1e6) / 1e6,
  };
}
