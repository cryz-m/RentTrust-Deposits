import { trustlessWork, type TrustlessWorkClient, type UnsignedTransactionResponse } from "../../lib/trustless-work.ts";
import { getPlatformKeypair, type PlatformRole } from "../stellar/platform-keys.ts";
import { wrapFeeBumpTransaction } from "../stellar/sponsor.ts";
import { signTransactionXdr, transactionHashHex, verifyHorizonTransactionSuccess } from "../stellar/transactions.ts";
import { ensureUserEmbeddedWallet, signUserTransactionXdr } from "../wallet/embedded-wallet.ts";

/** Who must sign an escrow transaction: a user's embedded wallet or a platform-held role key. */
export type EscrowSigner = { kind: "user"; userId: string } | { kind: "platform"; role: PlatformRole };

export type EscrowTwClient = Pick<
  TrustlessWorkClient,
  "deployEscrow" | "fundEscrow" | "approveMilestone" | "releaseFunds" | "startDispute" | "resolveDispute" | "sendTransaction" | "getEscrow" | "platformFeePercent"
>;

/** Shared dependency surface for every service that moves escrow funds. */
export interface EscrowTxDeps {
  trustlessWork?: EscrowTwClient;
  ensureWallet?: (userId: string, email: string) => Promise<string>;
  signXdr?: (userId: string, xdr: string) => Promise<{ signedXdr: string; publicKey: string }>;
  platformPublicKey?: (role: PlatformRole) => string;
  signPlatformXdr?: (role: PlatformRole, xdr: string) => string;
  wrapFeeBump?: typeof wrapFeeBumpTransaction;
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
    verifyTx: deps?.verifyTx ?? ((txHash) => verifyHorizonTransactionSuccess(txHash)),
  };
}

/**
 * Signs the unsigned XDR as `signer`, lets the sponsor pay the fee, and submits it through
 * Trustless Work. Returns the network hash of the submitted envelope — never a made-up value.
 */
export async function executeEscrowTx(
  input: { depositId: string; operation: string; tx: UnsignedTransactionResponse; signer: EscrowSigner },
  deps: ResolvedEscrowTxDeps,
): Promise<{ txHash: string; contractId: string | null }> {
  const signedXdr = input.signer.kind === "user"
    ? (await deps.signXdr(input.signer.userId, input.tx.unsignedTransaction)).signedXdr
    : deps.signPlatformXdr(input.signer.role, input.tx.unsignedTransaction);
  const bumped = await deps.wrapFeeBump({ innerXdr: signedXdr });
  const sent = await deps.trustlessWork.sendTransaction({ depositId: input.depositId, operation: input.operation, signedXdr: bumped.feeBumpXdr, txHash: bumped.txHash });
  // Never report a live hash as done until Horizon confirms the envelope succeeded; simulated runs have no ledger.
  // Horizon indexes a fee-bump transaction by its inner hash, so verify the signed inner envelope, not the bump hash.
  if (sent.mode === "live") await deps.verifyTx(transactionHashHex(signedXdr));
  return { txHash: sent.txHash, contractId: sent.contractId };
}
