import { trustlessWork, type SentTransactionResponse, type TrustlessWorkClient, type UnsignedTransactionResponse } from "../../lib/trustless-work.ts";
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
 * A submission that threw may still have been accepted (the response was lost). Only the ledger can
 * settle that: look up the hash signed locally and, when it confirms success, report it. A failed
 * lookup rethrows the original submit error, never the lookup error.
 */
async function recoverSubmitted(
  txHash: string,
  deps: ResolvedEscrowTxDeps,
  submitError: unknown,
): Promise<{ txHash: string; contractId: null }> {
  try {
    await deps.verifyTx(txHash);
  } catch {
    throw submitError;
  }
  return { txHash, contractId: null };
}

/**
 * Signs the unsigned XDR as `signer` and gets the envelope on-chain.
 * - Deploy: always through the TW helper with the inner signed XDR. The TW indexer only knows escrows
 *   deployed by that endpoint, and it returns the contract id. The host pays this fee from the 1 XLM
 *   sponsored starting balance, so no fee-bump is involved.
 * - Other sponsored operations: Trustless Work rejects fee-bumps (`STELLAR_TX_FEE_BUMP_REJECTED`),
 *   so the fee-bump goes straight to Horizon and the inner hash is verified.
 * - Other unsponsored operations: the inner signed XDR goes through the TW helper.
 * Submitting is not idempotent at the ledger level, so a non-deploy submit that throws is reconciled
 * by verifying the locally known inner hash instead of being retried blindly.
 * Returns the network hash of the submitted envelope — never a made-up value.
 */
export async function executeEscrowTx(
  input: {
    depositId: string;
    operation: string;
    tx: UnsignedTransactionResponse;
    signer: EscrowSigner;
    /**
     * Called with the signed envelope's hash and the step (`operation`) it belongs to,
     * before anything is submitted (see escrow-operation.ts).
     */
    onSigned?: (txHash: string, step: string) => Promise<void>;
    /**
     * Called immediately before a live network submission. A failure before
     * this point is deterministic (nothing can land) and may release the claim;
     * after it, the outcome is unknown and the claim must be kept.
     */
    onSubmit?: () => Promise<void>;
  },
  deps: ResolvedEscrowTxDeps,
): Promise<{ txHash: string; contractId: string | null }> {
  const signedXdr = input.signer.kind === "user"
    ? (await deps.signXdr(input.signer.userId, input.tx.unsignedTransaction)).signedXdr
    : deps.signPlatformXdr(input.signer.role, input.tx.unsignedTransaction);
  // The inner envelope's hash: Horizon indexes fee-bumps by it, and it is the only hash known locally
  // before a submit response arrives.
  const innerHash = transactionHashHex(signedXdr);
  // Record the signed hash before anything is submitted, so a lost response can be reconciled.
  await input.onSigned?.(innerHash, input.operation);

  if (input.operation === "deployEscrow") {
    // A deploy is never reconciled: the caller needs the contract id that only the TW response
    // carries, and inventing one would point the deposit at a contract that may not exist.
    // Simulated runs reach no ledger, so their failures are deterministic too.
    if (input.tx.mode !== "simulated") await input.onSubmit?.();
    const sent = await deps.trustlessWork.sendTransaction({ depositId: input.depositId, operation: input.operation, signedXdr, txHash: innerHash });
    // Never report a live hash as done until Horizon confirms the envelope succeeded; simulated runs have no ledger.
    if (sent.mode === "live") await deps.verifyTx(sent.txHash);
    return { txHash: sent.txHash, contractId: sent.contractId };
  }

  const bumped = await deps.wrapFeeBump({ innerXdr: signedXdr });

  // A simulated envelope has no ledger; even with a sponsor configured it must never reach Horizon.
  if (bumped.mode === "sponsored" && input.tx.mode !== "simulated") {
    let submitted: { hash: string };
    await input.onSubmit?.();
    try {
      submitted = await deps.submitFeeBumpXdr(bumped.feeBumpXdr);
    } catch (error) {
      // The fee-bump may have landed before the response was lost; never resubmit, reconcile by hash.
      return recoverSubmitted(innerHash, deps, error);
    }
    // Horizon indexes a fee-bump transaction by its inner hash, so verify the signed inner envelope.
    await deps.verifyTx(innerHash);
    return { txHash: submitted.hash || bumped.txHash, contractId: null };
  }

  // Trustless Work only accepts the inner envelope. Send it explicitly, never `bumped.feeBumpXdr`,
  // and report the inner hash: the local fee-bump envelope was never submitted through this path.
  let sent: SentTransactionResponse;
  if (input.tx.mode !== "simulated") await input.onSubmit?.();
  try {
    sent = await deps.trustlessWork.sendTransaction({ depositId: input.depositId, operation: input.operation, signedXdr, txHash: innerHash });
  } catch (error) {
    // Simulated runs never reconcile; a live submit that threw may hide an applied operation.
    if (input.tx.mode === "simulated") throw error;
    return recoverSubmitted(innerHash, deps, error);
  }
  if (sent.mode === "live") await deps.verifyTx(innerHash);
  return { txHash: sent.txHash, contractId: sent.contractId };
}
