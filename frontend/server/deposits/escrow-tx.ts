import { trustlessWork, type TrustlessWorkClient, type UnsignedTransactionResponse } from "../../lib/trustless-work.ts";
import { getPlatformKeypair, type PlatformRole } from "../stellar/platform-keys.ts";
import { wrapFeeBumpTransaction } from "../stellar/sponsor.ts";
import { signTransactionXdr, submitToHorizon, transactionHashHex, verifyHorizonTransactionSuccess } from "../stellar/transactions.ts";
import { ensureUserEmbeddedWallet, signUserTransactionXdr } from "../wallet/embedded-wallet.ts";

/** Who must sign an escrow transaction: a user's embedded wallet or a platform-held role key. */
export type EscrowSigner = { kind: "user"; userId: string } | { kind: "platform"; role: PlatformRole };

export type EscrowTwClient = Pick<
  TrustlessWorkClient,
  | "deployEscrow"
  | "fundEscrow"
  | "approveMilestone"
  | "releaseFunds"
  | "startDispute"
  | "resolveDispute"
  | "sendTransaction"
  | "getEscrow"
  | "platformFeePercent"
>;

/** Shared dependency surface for every service that moves escrow funds. */
export interface EscrowTxDeps {
  trustlessWork?: EscrowTwClient;
  ensureWallet?: (userId: string, email: string) => Promise<string>;
  signXdr?: (userId: string, xdr: string) => Promise<{ signedXdr: string; publicKey: string }>;
  platformPublicKey?: (role: PlatformRole) => string;
  signPlatformXdr?: (role: PlatformRole, xdr: string) => string;
  wrapFeeBump?: typeof wrapFeeBumpTransaction;
  /** Submits a sponsor-paid fee-bump envelope straight to Horizon; Trustless Work rejects fee-bumps. */
  submitFeeBumpXdr?: (feeBumpXdr: string) => Promise<{ hash: string }>;
  /** Confirms a live transaction hash on Horizon; must reject unless the envelope succeeded. */
  verifyTx?: (txHash: string) => Promise<void>;
}

export type ResolvedEscrowTxDeps = Required<EscrowTxDeps>;

export function resolveEscrowTxDeps(deps?: EscrowTxDeps): ResolvedEscrowTxDeps {
  return {
    trustlessWork: deps?.trustlessWork ?? trustlessWork,
    // Money flows require a USDC-ready wallet: onboarding failures must surface here.
    ensureWallet: deps?.ensureWallet ?? ((uid, email) => ensureUserEmbeddedWallet(uid, email, { onboarding: "required" })),
    signXdr: deps?.signXdr ?? ((uid, xdr) => signUserTransactionXdr(uid, xdr)),
    platformPublicKey: deps?.platformPublicKey ?? ((role) => getPlatformKeypair(role).publicKey()),
    signPlatformXdr: deps?.signPlatformXdr ?? ((role, xdr) => signTransactionXdr(xdr, getPlatformKeypair(role))),
    wrapFeeBump: deps?.wrapFeeBump ?? wrapFeeBumpTransaction,
    submitFeeBumpXdr: deps?.submitFeeBumpXdr ?? ((feeBumpXdr) => submitToHorizon(feeBumpXdr)),
    verifyTx: deps?.verifyTx ?? ((txHash) => verifyHorizonTransactionSuccess(txHash)),
  };
}

/**
 * Signs the unsigned XDR as `signer` and gets the envelope on-chain.
 * - Deploy: always through the TW helper with the inner signed XDR. The TW indexer only knows escrows
 *   deployed by that endpoint, and it returns the contract id. The host pays this fee from the 1 XLM
 *   sponsored starting balance, so no fee-bump is involved.
 * - Other sponsored operations: Trustless Work rejects fee-bumps (`STELLAR_TX_FEE_BUMP_REJECTED`),
 *   so the fee-bump goes straight to Horizon and the inner hash is verified.
 * - Other unsponsored operations: the inner signed XDR goes through the TW helper.
 * Returns the network hash of the submitted envelope — never a made-up value.
 */
export async function executeEscrowTx(
  input: {
    depositId: string;
    operation: string;
    tx: UnsignedTransactionResponse;
    signer: EscrowSigner;
    /** Called with the signed envelope's hash before anything is submitted (see escrow-operation.ts). */
    onSigned?: (txHash: string) => Promise<void>;
  },
  deps: ResolvedEscrowTxDeps,
): Promise<{ txHash: string; contractId: string | null }> {
  const signedXdr = input.signer.kind === "user"
    ? (await deps.signXdr(input.signer.userId, input.tx.unsignedTransaction)).signedXdr
    : deps.signPlatformXdr(input.signer.role, input.tx.unsignedTransaction);
  // Horizon indexes every path below by this inner hash (fee-bumps included).
  await input.onSigned?.(transactionHashHex(signedXdr));

  if (input.operation === "deployEscrow") {
    const sent = await deps.trustlessWork.sendTransaction({ depositId: input.depositId, operation: input.operation, signedXdr, txHash: transactionHashHex(signedXdr) });
    // Never report a live hash as done until Horizon confirms the envelope succeeded; simulated runs have no ledger.
    if (sent.mode === "live") await deps.verifyTx(sent.txHash);
    return { txHash: sent.txHash, contractId: sent.contractId };
  }

  const bumped = await deps.wrapFeeBump({ innerXdr: signedXdr });

  // A simulated envelope has no ledger; even with a sponsor configured it must never reach Horizon.
  if (bumped.mode === "sponsored" && input.tx.mode !== "simulated") {
    const submitted = await deps.submitFeeBumpXdr(bumped.feeBumpXdr);
    // Horizon indexes a fee-bump transaction by its inner hash, so verify the signed inner envelope.
    await deps.verifyTx(transactionHashHex(signedXdr));
    return { txHash: submitted.hash || bumped.txHash, contractId: null };
  }

  // Trustless Work only accepts the inner envelope. Send it explicitly, never `bumped.feeBumpXdr`.
  const sent = await deps.trustlessWork.sendTransaction({ depositId: input.depositId, operation: input.operation, signedXdr, txHash: bumped.txHash });
  if (sent.mode === "live") await deps.verifyTx(transactionHashHex(signedXdr));
  return { txHash: sent.txHash, contractId: sent.contractId };
}
