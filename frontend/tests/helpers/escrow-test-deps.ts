import { Account, FeeBumpTransaction, Keypair, Networks, Operation, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { TrustlessWorkClient } from "../../lib/trustless-work.ts";
import type { EscrowTxDeps } from "../../server/deposits/escrow-tx.ts";
import type { PlatformRole } from "../../server/stellar/platform-keys.ts";
import { wrapFeeBumpTransaction } from "../../server/stellar/sponsor.ts";

/** Body field that names the required signer for each Trustless Work endpoint (per Swagger). */
const SIGNER_FIELD: Record<string, string> = {
  "/deployer/single-release": "signer",
  "/escrow/single-release/fund-escrow": "signer",
  "/escrow/single-release/approve-milestone": "approver",
  "/escrow/single-release/change-milestone-status": "serviceProvider",
  "/escrow/single-release/release-funds": "releaseSigner",
  "/escrow/single-release/dispute-escrow": "signer",
  "/escrow/single-release/resolve-dispute": "disputeResolver",
};
const REQUIRED: Record<string, string[]> = {
  "/deployer/single-release": ["signer", "engagementId", "title", "description", "roles", "amount", "platformFee", "milestones", "trustline"],
  "/escrow/single-release/fund-escrow": ["contractId", "signer", "amount"],
  "/escrow/single-release/approve-milestone": ["contractId", "milestoneIndex", "approver"],
  "/escrow/single-release/release-funds": ["contractId", "releaseSigner"],
  "/escrow/single-release/dispute-escrow": ["contractId", "signer"],
  "/escrow/single-release/resolve-dispute": ["contractId", "disputeResolver", "distributions"],
};

export type TwCall = { path: string; body: Record<string, unknown> };
export type SentTx = { operation: string; source: string; sponsored: boolean; txHash: string };

const sig = (s: { toXDR(): Uint8Array }) => Buffer.from(s.toXDR()).subarray(-64);

/**
 * In-process Trustless Work + Stellar stand-in for service tests:
 * - real TrustlessWorkClient, bodies checked against the Swagger `required` lists;
 * - unsigned XDR is a real envelope whose source is the endpoint's required signer;
 * - send-transaction rejects envelopes not signed by that signer (catches wrong-signer bugs);
 * - sponsored fee-bumps are "submitted to Horizon" in memory, never through the TW helper;
 * - resolve-dispute enforces "escrow must be disputed" and "distributions total the post-fee balance".
 */
export function createEscrowTestDeps(opts: { platformFeePercent?: number; balance?: number } = {}) {
  const users = new Map<string, Keypair>();
  const platform: Record<PlatformRole, Keypair> = { releaseSigner: Keypair.random(), disputeResolver: Keypair.random() };
  const calls: TwCall[] = [];
  const sent: SentTx[] = [];
  const verified: string[] = [];
  const bumps: string[] = [];
  const state = { disputed: false, balance: opts.balance ?? null as number | null };
  let pendingFundAmount: number | null = null;
  const userKey = (id: string) => users.get(id) ?? users.set(id, Keypair.random()).get(id)!;
  const platformFeePercent = opts.platformFeePercent ?? 1;

  const recordSent = (inner: Transaction, sponsored: boolean): { operation: string; txHash: string } => {
    const signedBySource = inner.signatures.some((s) => Keypair.fromPublicKey(inner.source).verify(Buffer.from(inner.hash()), sig(s)));
    if (!signedBySource) throw new Error("tx_bad_auth");
    const operation = String((inner.operations[0] as Operation.ManageData).name).replace(/^tw:/, "");
    // Horizon indexes a fee-bump transaction by its inner hash; record the same hash the service verifies.
    const txHash = Buffer.from(inner.hash()).toString("hex");
    if (operation === "startDispute") state.disputed = true;
    if (operation === "fundEscrow" && pendingFundAmount !== null) {
      // Horizon would report the escrow balance after funding; keep the stand-in honest for split tests.
      state.balance = pendingFundAmount;
      pendingFundAmount = null;
    }
    sent.push({ operation, source: inner.source, sponsored, txHash });
    return { operation, txHash };
  };

  const fetchFn = (async (url: string | URL, init?: RequestInit) => {
    const u = new URL(String(url));
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ path: u.pathname, body });
    if (u.pathname === "/helper/get-escrow-by-contract-ids") {
      return Response.json([{ contractId: u.searchParams.get("contractIds[]"), balance: state.balance, flags: { disputed: state.disputed } }]);
    }
    if (u.pathname === "/helper/send-transaction") {
      const env = TransactionBuilder.fromXDR(String(body.signedXdr), Networks.TESTNET);
      const inner = (env instanceof FeeBumpTransaction ? env.innerTransaction : env) as Transaction;
      let recorded: { operation: string };
      try {
        recorded = recordSent(inner, env instanceof FeeBumpTransaction);
      } catch {
        return Response.json({ status: "FAILED", message: "tx_bad_auth" }, { status: 400 });
      }
      return Response.json({ status: "SUCCESS", contractId: recorded.operation === "deployEscrow" ? "CESCROWTEST" : undefined });
    }
    const missing = (REQUIRED[u.pathname] ?? []).filter((k) => body[k] === undefined);
    if (missing.length || "depositId" in body) return Response.json({ status: "FAILED", message: `bad body: ${missing}` }, { status: 400 });
    if (u.pathname.endsWith("/fund-escrow")) pendingFundAmount = Number(body.amount);
    if (u.pathname.endsWith("/resolve-dispute")) {
      if (!state.disputed) return Response.json({ status: "FAILED", message: "Escrow not in dispute" }, { status: 500 });
      const total = (body.distributions as Array<{ amount: number }>).reduce((a, d) => a + d.amount, 0);
      // The contract requires distributions to total the current gross balance; fees come off on-chain.
      // Compare integer stroops with no tolerance so a single-stroop mismatch cannot pass.
      if (state.balance !== null) {
        const totalStroops = Math.round(total * 1e7);
        const balanceStroops = Math.round(state.balance * 1e7);
        if (totalStroops !== balanceStroops) {
          return Response.json({ status: "FAILED", message: `distributions ${total} (${totalStroops} stroops) != balance ${state.balance} (${balanceStroops} stroops)` }, { status: 500 });
        }
      }
    }
    const source = String(body[SIGNER_FIELD[u.pathname]]);
    const op = u.pathname.split("/").pop()!.replace(/-./g, (m) => m[1].toUpperCase());
    const name = { singleRelease: "deployEscrow", disputeEscrow: "startDispute" }[op] ?? op;
    const tx = new TransactionBuilder(new Account(source, "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.manageData({ name: `tw:${name}`, value: "x" })).setTimeout(300).build();
    return Response.json({ status: "SUCCESS", unsignedTransaction: tx.toXDR() });
  }) as typeof fetch;

  const deps: Required<EscrowTxDeps> = {
    trustlessWork: new TrustlessWorkClient({ apiUrl: "https://tw.test", apiKey: "tw_test_key", platformFeePercent, retryDelayMs: 0, fetchFn }),
    ensureWallet: async (userId) => userKey(userId).publicKey(),
    signXdr: async (userId, xdr) => {
      const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
      tx.sign(userKey(userId));
      return { signedXdr: tx.toXDR(), publicKey: userKey(userId).publicKey() };
    },
    platformPublicKey: (role) => platform[role].publicKey(),
    signPlatformXdr: (role, xdr) => {
      const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
      tx.sign(platform[role]);
      return tx.toXDR();
    },
    wrapFeeBump: wrapFeeBumpTransaction,
    // Horizon stand-in for sponsored envelopes: Trustless Work never sees these.
    submitFeeBumpXdr: async (feeBumpXdr) => {
      const env = TransactionBuilder.fromXDR(feeBumpXdr, Networks.TESTNET);
      if (!(env instanceof FeeBumpTransaction)) throw new Error("submitFeeBumpXdr must receive a fee-bump envelope.");
      bumps.push(feeBumpXdr);
      recordSent(env.innerTransaction as Transaction, true);
      return { hash: Buffer.from(env.hash()).toString("hex") };
    },
    // Horizon stand-in: only hashes this fake submitted are considered confirmed.
    verifyTx: async (txHash) => {
      if (!sent.some((t) => t.txHash === txHash)) throw new Error(`Horizon: transaction ${txHash} not found.`);
      verified.push(txHash);
    },
  };
  return { deps, calls, sent, verified, bumps, state, platform, userKey, platformAddress: () => platform.releaseSigner.publicKey() };
}

