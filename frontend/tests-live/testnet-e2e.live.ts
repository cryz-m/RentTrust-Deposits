/**
 * Live Stellar Testnet + Trustless Work (dev API) end-to-end run of the five pilot scenarios (#24).
 *
 * Opt-in: it moves real testnet funds and needs credentials, so `pnpm test` never runs it.
 * Run with `RT_TESTNET_E2E=1 pnpm test:testnet` and the env vars listed in docs/operations/testnet-e2e.md.
 * Every on-chain hash the services return is checked on Horizon (`successful: true`).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { Account, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { runAutoReleaseCron } from "../server/cron/auto-release.ts";
import { proposePartialClaim } from "../server/deposits/claim.ts";
import { respondToPartialClaim } from "../server/deposits/claim-response.ts";
import { createDepositLink } from "../server/deposits/create.ts";
import { deployDepositEscrow, fundDepositEscrow } from "../server/deposits/escrow.ts";
import { cancelDepositBeforeCheckIn, extendDepositDates } from "../server/deposits/lifecycle.ts";
import { proposeInternalReviewResolution, recordPartyResolutionConsent } from "../server/deposits/mediation.ts";
import { approveAndReleaseDeposit } from "../server/deposits/release.ts";
import { Keypair, getHorizonUrl, getNetworkPassphrase, getUsdcAsset, loadHorizonAccount, submitToHorizon } from "../server/stellar/transactions.ts";
import { DeterministicTestnetWalletProvider, ensureUserEmbeddedWallet, signUserTransactionXdr } from "../server/wallet/embedded-wallet.ts";
import { createE2EDeps } from "../tests/helpers/e2e-harness.ts";
import { completeOnboarding } from "../tests/helpers/onboarding-fixtures.ts";

const REQUIRED_ENV = [
  "TRUSTLESS_WORK_API_KEY",
  "TRUSTLESS_WORK_RELEASE_SIGNER_SECRET",
  "TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET",
  "TRUSTLESS_WORK_PLATFORM_ADDRESS",
  "RT_TESTNET_USDC_FUNDER_SECRET",
];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]?.trim());
const skip = process.env.RT_TESTNET_E2E !== "1" ? "set RT_TESTNET_E2E=1 to run against Stellar Testnet" : missing.length ? `missing env: ${missing.join(", ")}` : false;
// Small amounts keep the funder's testnet USDC usable for many runs.
const AMOUNT = Number(process.env.RT_TESTNET_DEPOSIT_AMOUNT ?? "5");

const ONCHAIN_ATTEMPTS = 3;
const ONCHAIN_RETRY_MS = 1_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Horizon read for the assertion only. Transport failures, 5xx and 404 are retried, because Horizon
 * can take a moment to index a freshly submitted transaction; a 400/403 is a real answer and fails
 * immediately. A 404 that survives every attempt is returned so `expectOnChain` fails with `not found`.
 * Nothing here can turn `successful: false` into a pass.
 */
async function fetchHorizonTransaction(hash: string, label: string): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < ONCHAIN_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(`${getHorizonUrl()}/transactions/${hash}`);
      if (res.status === 404) {
        if (attempt === ONCHAIN_ATTEMPTS - 1) return res;
        lastError = new Error(`${label}: Horizon returned 404 for ${hash} (indexing lag)`);
      } else if (res.status < 500) {
        return res;
      } else {
        lastError = new Error(`${label}: Horizon returned ${res.status} for ${hash}`);
      }
    } catch (error) {
      lastError = error;
    }
    if (attempt < ONCHAIN_ATTEMPTS - 1) await sleep(ONCHAIN_RETRY_MS * 2 ** attempt);
  }
  throw lastError;
}

async function expectOnChain(hash: string | null | undefined, label: string) {
  assert.match(String(hash), /^[a-f0-9]{64}$/, `${label}: not a transaction hash`);
  const res = await fetchHorizonTransaction(String(hash), label);
  assert.equal(res.status, 200, `${label}: ${hash} not found on Horizon`);
  assert.equal(((await res.json()) as { successful?: boolean }).successful, true, `${label}: ${hash} failed on-chain`);
  console.log(JSON.stringify({ event: "testnet_tx", label, hash, explorer: `https://stellar.expert/explorer/testnet/tx/${hash}` }));
}

/** Sends testnet USDC from the funder so the guest can fund the escrow. */
async function sendUsdc(destination: string, amount: number) {
  const funder = Keypair.fromSecret(process.env.RT_TESTNET_USDC_FUNDER_SECRET!.trim());
  // The account read retries transient network failures; the submit below intentionally does not.
  const account = await loadHorizonAccount(funder.publicKey());
  if (!account) throw new Error("USDC funder account does not exist on testnet.");
  const tx = new TransactionBuilder(new Account(funder.publicKey(), account.sequence), { fee: "1000", networkPassphrase: getNetworkPassphrase() })
    .addOperation(Operation.payment({ destination, asset: getUsdcAsset(), amount: amount.toFixed(7) }))
    .setTimeout(120)
    .build();
  tx.sign(funder);
  return submitToHorizon(tx.toXDR());
}

/** Live deps: Trustless Work, platform keys and fee sponsorship come from env; only the DB stays in memory. */
function createLiveDeps() {
  const base = createE2EDeps();
  // Fresh keypairs per run so every scenario onboards new testnet accounts (Friendbot or sponsor).
  const provider = new DeterministicTestnetWalletProvider(`rt-live-${Date.now()}-${Math.random()}`);
  const walletDeps = { userStore: base.store.user as never, provider };
  return {
    store: base.store,
    deps: {
      db: base.deps.db,
      paymentRail: base.deps.paymentRail,
      transitionStatus: base.deps.transitionStatus,
      ensureWallet: (userId: string, email: string) => ensureUserEmbeddedWallet(userId, email, { ...walletDeps, onboarding: "required" }),
      signXdr: (userId: string, xdr: string) => signUserTransactionXdr(userId, xdr, walletDeps),
      listActiveHolds: async () => [],
      isComplianceKillSwitchEnabled: () => false,
    },
  };
}

/** Evidence upload goes to S3 and is covered elsewhere; here a verified record stands in for it. */
async function verifiedEvidence(store: ReturnType<typeof createLiveDeps>["store"], depositRequestId: string, uploaderId: string, uploaderRole: "HOST" | "GUEST") {
  const ev = await store.evidenceFile.create({ data: { depositRequestId, uploaderId, uploaderRole, stage: uploaderRole === "HOST" ? "CHECKOUT_CLAIM" : "DISPUTE_RESPONSE", storageKey: `live/${depositRequestId}/${uploaderId}`, mimeType: "image/jpeg", sizeBytes: 1024, sha256Hash: "0".repeat(64), verifiedAt: new Date() } });
  return [ev.id as string];
}

async function setupFundedDeposit(reviewWindowHours = 48) {
  const { store, deps } = createLiveDeps();
  await store.user.create({ data: { id: "host_1", email: "host@renttrust.test", role: "HOST" } });
  await store.user.create({ data: { id: "guest_1", email: "guest@renttrust.test", role: "GUEST" } });
  await store.property.create({ data: { id: "prop_1", hostId: "host_1", name: "Testnet Villa", reviewWindowHours, currency: "USDC", isActive: true, ...completeOnboarding() } });
  const checkInAt = new Date(Date.now() + 86_400_000);
  const checkoutAt = new Date(Date.now() + 4 * 86_400_000);
  const deposit = await createDepositLink("host_1", { propertyId: "prop_1", guestEmail: "guest@renttrust.test", guestName: "Ana", amount: AMOUNT, checkInAt, checkoutAt }, { db: store });
  await store.depositRequest.update({ where: { id: deposit.id }, data: { guestId: "guest_1" } });
  await deps.ensureWallet("host_1", "host@renttrust.test");
  const guest = await deps.ensureWallet("guest_1", "guest@renttrust.test");
  await sendUsdc(guest, AMOUNT);

  await store.auditEvent.create({ data: { depositRequestId: deposit.id, actorId: "guest_1", actorRole: "GUEST", eventType: "TERMS_ACCEPTED" } });
  const deployed = await deployDepositEscrow({ depositRequestId: deposit.id, actorId: "guest_1", actorRole: "GUEST" }, deps);
  await expectOnChain(deployed.escrow.deployTxHash, "deploy");
  const funded = await fundDepositEscrow({ depositRequestId: deposit.id, actorId: "guest_1", actorRole: "GUEST" }, deps);
  await expectOnChain(funded.escrow.fundTxHash, "fund");
  return { store, deps, depositId: deposit.id, checkoutAt };
}

test("Testnet scenario 1: fund -> host approves -> 100% release", { skip, timeout: 300_000 }, async () => {
  const { deps, depositId } = await setupFundedDeposit();
  const released = await approveAndReleaseDeposit({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST", reason: "No damages" }, deps);
  await expectOnChain(released.releaseTxHash, "release");
});

test("Testnet scenario 2: expired review window -> cron auto-release", { skip, timeout: 300_000 }, async () => {
  const { store, deps, depositId } = await setupFundedDeposit();
  await store.depositRequest.update({ where: { id: depositId }, data: { reviewDeadlineAt: new Date(Date.now() - 60_000) } });
  const result = await runAutoReleaseCron(
    { now: new Date() },
    {
      db: store,
      releaseDeposit: (input) => approveAndReleaseDeposit(input, deps),
      compliance: { listActiveHolds: async () => [] },
      isComplianceKillSwitchEnabled: () => false,
    },
  );
  assert.deepEqual(result.errors, []);
  const escrow = (await store.depositRequest.findUnique({ where: { id: depositId }, include: { escrowRecord: true } })) as { escrowRecord: { releaseTxHash: string } };
  await expectOnChain(escrow.escrowRecord.releaseTxHash, "auto-release");
});

test("Testnet scenario 3: partial claim -> guest accepts -> split", { skip, timeout: 300_000 }, async () => {
  const { store, deps, depositId } = await setupFundedDeposit();
  await proposePartialClaim({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST", category: "DAMAGE", claimedAmount: AMOUNT / 5, reason: "Broken lamp", evidenceFileIds: await verifiedEvidence(store, depositId, "host_1", "HOST") }, { db: store });
  const accepted = await respondToPartialClaim({ depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST", action: "ACCEPT" }, deps);
  await expectOnChain(accepted.escrow?.releaseTxHash as string, "accept-split");
});

test("Testnet scenario 4: partial claim -> guest disputes -> mediator split", { skip, timeout: 300_000 }, async () => {
  const { store, deps, depositId } = await setupFundedDeposit();
  await store.user.create({ data: { id: "med_1", email: "mediator@renttrust.test", role: "ADMIN_MEDIATOR" } });
  await proposePartialClaim({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST", category: "KEYS", claimedAmount: AMOUNT / 2, reason: "Lost key", evidenceFileIds: await verifiedEvidence(store, depositId, "host_1", "HOST") }, { db: store });
  await respondToPartialClaim({ depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST", action: "DISPUTE", note: "Key was in the lockbox" }, deps);
  // #97 scopes mediator actions to the assigned case; the fixture must assign the mediator explicitly.
  await store.depositRequest.update({ where: { id: depositId }, data: { assignedMediatorId: "med_1" } });
  await proposeInternalReviewResolution({ depositRequestId: depositId, reviewerId: "med_1", reviewerRole: "ADMIN_MEDIATOR", hostAmount: AMOUNT * 0.3, guestAmount: AMOUNT * 0.7, justification: "Shared responsibility" }, deps);
  await recordPartyResolutionConsent({ depositRequestId: depositId, actorId: "host_1", actorRole: "HOST" }, deps);
  const resolved = await recordPartyResolutionConsent({ depositRequestId: depositId, actorId: "guest_1", actorRole: "GUEST" }, deps);
  if (!("releaseTxHash" in resolved)) throw new Error("Expected executed split");
  await expectOnChain(resolved.releaseTxHash, "mediated-split");
});

test("Testnet scenario 5: stay extension and pre-check-in cancellation refund", { skip, timeout: 300_000 }, async () => {
  const ext = await setupFundedDeposit();
  const newCheckoutAt = new Date(ext.checkoutAt.getTime() + 2 * 86_400_000);
  const extended = await extendDepositDates({ depositRequestId: ext.depositId, actorId: "host_1", actorRole: "HOST", newCheckoutAt }, ext.deps);
  assert.equal(extended.reviewDeadlineAt.getTime(), newCheckoutAt.getTime() + 48 * 3600_000);
  const cancelled = await cancelDepositBeforeCheckIn({ depositRequestId: ext.depositId, actorId: "guest_1", actorRole: "GUEST", reason: "Flight cancelled" }, ext.deps);
  await expectOnChain(cancelled.releaseTxHash, "cancel-refund");
});
