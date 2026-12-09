import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  CANONICAL_PRIVACY_V2_TEXT,
  CANONICAL_TERMS_V2_TEXT,
  CURRENT_PRIVACY_HASH,
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_HASH,
  CURRENT_TERMS_VERSION,
  DEFAULT_CONSENT_SCOPE,
  buildConsentRecord,
  buildFiscalReceiptBreakdown,
  formatConsentReceiptText,
  getCanonicalLegalMetadata,
  validateConsentVersionPayload,
} from "../lib/legal-cr.ts";
import { EscrowServiceError, fundDepositEscrow, type EscrowDeps } from "../server/deposits/escrow.ts";
import { submitPublicGuestConsent, type PublicConsentDb } from "../server/deposits/public-consent.ts";

test("legal-cr v2 exports deterministic SHA-256 hashes aligned with canonical texts", () => {
  assert.equal(CURRENT_TERMS_VERSION, "2026-12-cr-v2");
  assert.equal(CURRENT_PRIVACY_VERSION, "2026-12-cr-v2");
  assert.equal(
    CURRENT_TERMS_HASH,
    createHash("sha256").update(CANONICAL_TERMS_V2_TEXT, "utf8").digest("hex"),
  );
  assert.equal(
    CURRENT_PRIVACY_HASH,
    createHash("sha256").update(CANONICAL_PRIVACY_V2_TEXT, "utf8").digest("hex"),
  );
  assert.match(CURRENT_TERMS_HASH, /^[0-9a-f]{64}$/);
  assert.match(CURRENT_PRIVACY_HASH, /^[0-9a-f]{64}$/);

  const meta = getCanonicalLegalMetadata();
  assert.equal(meta.termsVersion, CURRENT_TERMS_VERSION);
  assert.equal(meta.termsHash, CURRENT_TERMS_HASH);
  assert.equal(meta.privacyVersion, CURRENT_PRIVACY_VERSION);
  assert.equal(meta.privacyHash, CURRENT_PRIVACY_HASH);
  assert.equal(meta.consentScope, DEFAULT_CONSENT_SCOPE);
});

test("buildConsentRecord extracts trusted proxy IP, user agent, UTC timestamp, and full evidentiary fields", () => {
  const request = new Request("https://example.com/api/public/deposits/villa-azul", {
    method: "POST",
    headers: { "x-forwarded-for": "201.191.10.5, 10.0.0.1", "user-agent": "RentTrustTest/1.0" },
  });
  const record = buildConsentRecord({
    request,
    userId: "usr_guest_1",
    sessionId: "sess_abc123",
    otpVerifiedAt: "2026-12-08T01:00:00.000Z",
    method: "OTP_VERIFIED_PORTAL",
  });
  assert.equal(record.termsVersion, CURRENT_TERMS_VERSION);
  assert.equal(record.termsHash, CURRENT_TERMS_HASH);
  assert.equal(record.privacyVersion, CURRENT_PRIVACY_VERSION);
  assert.equal(record.privacyHash, CURRENT_PRIVACY_HASH);
  assert.equal(record.consentScope, DEFAULT_CONSENT_SCOPE);
  assert.equal(record.ipAddress, "201.191.10.5");
  assert.equal(record.userAgent, "RentTrustTest/1.0");
  assert.equal(record.userId, "usr_guest_1");
  assert.equal(record.sessionId, "sess_abc123");
  assert.equal(record.otpVerifiedAt, "2026-12-08T01:00:00.000Z");
  assert.equal(record.method, "OTP_VERIFIED_PORTAL");
  assert.match(record.acceptedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

  const cfReq = new Request("https://example.com", {
    headers: { "cf-connecting-ip": "186.15.42.9", "x-forwarded-for": "spoofed, 10.0.0.1" },
  });
  assert.equal(buildConsentRecord({ request: cfReq }).ipAddress, "186.15.42.9");

  const invalidIpReq = new Request("https://example.com", {
    headers: { "x-forwarded-for": "not an ip!!, 198.51.100.2" },
  });
  assert.equal(buildConsentRecord({ request: invalidIpReq }).ipAddress, "198.51.100.2");
});

test("validateConsentVersionPayload validates versions and hashes and rejects mismatches", () => {
  assert.equal(validateConsentVersionPayload({}).ok, true);
  assert.equal(
    validateConsentVersionPayload({
      termsVersion: CURRENT_TERMS_VERSION,
      termsHash: CURRENT_TERMS_HASH,
      privacyVersion: CURRENT_PRIVACY_VERSION,
      privacyHash: CURRENT_PRIVACY_HASH,
      consentScope: DEFAULT_CONSENT_SCOPE,
    }).ok,
    true,
  );
  assert.equal(validateConsentVersionPayload({ termsVersion: "2026-12-cr-v1" }).ok, false);
  assert.equal(validateConsentVersionPayload({ termsHash: "deadbeef" }).ok, false);
  assert.equal(validateConsentVersionPayload({ privacyVersion: "old-v1" }).ok, false);
  assert.equal(validateConsentVersionPayload({ privacyHash: "0".repeat(64) }).ok, false);
  assert.equal(validateConsentVersionPayload({ consentScope: "" }).ok, false);
  assert.equal(validateConsentVersionPayload({ acceptedPrivacy: false }).ok, false);
});

test("formatConsentReceiptText renders downloadable receipt with versions, hashes, and audit metadata", () => {
  const request = new Request("https://example.com", {
    headers: { "x-real-ip": "190.10.20.30", "user-agent": "Mozilla/5.0" },
  });
  const consent = buildConsentRecord({
    request,
    userId: "guest_1",
    sessionId: "sess_1",
    otpVerifiedAt: "2026-12-08T01:05:00.000Z",
    method: "OTP_VERIFIED_PORTAL",
  });
  const text = formatConsentReceiptText({
    consent,
    depositId: "dep_1",
    publicSlug: "villa-azul",
    guestName: "Sofía Ramírez",
    guestEmail: "sofia@example.com",
    auditEventId: "aud_1",
  });
  assert.ok(text.includes(CURRENT_TERMS_VERSION));
  assert.ok(text.includes(CURRENT_TERMS_HASH));
  assert.ok(text.includes(CURRENT_PRIVACY_VERSION));
  assert.ok(text.includes(CURRENT_PRIVACY_HASH));
  assert.ok(text.includes("190.10.20.30"));
  assert.ok(text.includes("aud_1"));
  assert.ok(text.includes("sofia@example.com"));
});

test("buildFiscalReceiptBreakdown distinguishes zero retention from partial retention", () => {
  const fullRefund = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount: 0, currency: "USDC" });
  assert.equal(fullRefund.custodyLabel, "Garantía en custodia (no sujeta / fuera del hecho generador del IVA mientras sea reembolsable)");
  assert.equal(fullRefund.refundedAmount, 250);
  assert.equal(fullRefund.invoiceNotice, null);

  const partial = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount: 75, currency: "USDC" });
  assert.equal(partial.refundedAmount, 175);
  assert.equal(partial.claimCategory, "DAMAGE");
  assert.match(partial.invoiceNotice ?? "", /indemnización o reposición.*daños físicos/i);
  assert.ok(partial.summaryText.includes("Garantía en custodia (no sujeta / fuera del hecho generador del IVA mientras sea reembolsable)"));
});

test("fundDepositEscrow rejects funding when TERMS_ACCEPTED audit event is missing", async () => {
  const deps: EscrowDeps = {
    db: {
      depositRequest: {
        updateMany: async () => ({ count: 1 }),
        findUnique: async () => ({
          id: "dep_1", publicSlug: "villa-azul", hostId: "host_1", guestId: "guest_1", amount: "250", currency: "USDC", status: "PENDING_FUND",
          host: { id: "host_1", email: "host@example.com", stellarPublicKey: "GHOST" },
          guest: { id: "guest_1", email: "guest@example.com", stellarPublicKey: "GGUEST" },
          property: { name: "Villa Azul" }, escrowRecord: null,
        }),
      },
      escrowRecord: { upsert: async () => ({} as never), update: async () => ({} as never) },
      auditEvent: { findFirst: async () => null },
    },
    transitionStatus: async () => ({}),
  };
  await assert.rejects(
    () => fundDepositEscrow({ depositRequestId: "dep_1", actorId: "guest_1", actorRole: "GUEST" }, deps),
    (err: unknown) => err instanceof EscrowServiceError && err.status === 400 && err.message === "Guest must accept terms before funding",
  );
});

test("buildFiscalReceiptBreakdown with fees lists platform and network fees and the net amounts", () => {
  const r = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount: 75, currency: "USDC", platformFeePercent: 1 });
  assert.equal(r.platformFee, 2.5);
  assert.equal(r.networkFee, 0.75);
  // 246.75 net, $3.25 total fees split 50/50 ($1.625 guest / $1.625 host).
  assert.equal(r.guestFeeShare, 1.625);
  assert.equal(r.hostFeeShare, 1.625);
  assert.equal(r.retainedNetAmount, 73.375);
  assert.equal(r.refundedNetAmount, 173.375);
  assert.match(r.summaryText, /Comisión de plataforma \(1%\)/);
  assert.match(r.summaryText, /Trustless Work \(0\.3%\)/);
  assert.match(r.summaryText, /Neto recibido por el alojamiento/);

  const noFees = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount: 0, currency: "USDC" });
  assert.doesNotMatch(noFees.summaryText, /Comisión/);
});

function createPublicConsentMockDb(overrides?: {
  status?: string;
  guestId?: string | null;
  guestEmail?: string;
  emailVerifiedAt?: Date | null;
  audits?: Array<Record<string, unknown>>;
}): PublicConsentDb {
  const audits = overrides?.audits ?? [];
  const record = {
    id: "dep_1",
    publicSlug: "villa-azul",
    status: overrides?.status ?? "PENDING_FUND",
    publicSlugExpiresAt: null,
    assignedMediatorId: null,
    guestId: overrides?.guestId ?? null,
    guestEmail: overrides?.guestEmail ?? "sofia@example.com",
    guestName: "Sofía Ramírez",
  };
  return {
    depositRequest: {
      findUnique: async () => record,
      update: async ({ data }) => ({
        id: record.id,
        publicSlug: record.publicSlug,
        guestName: String(data.guestName ?? record.guestName),
        guestEmail: String(data.guestEmail ?? record.guestEmail),
        status: record.status,
      }),
    },
    user: {
      findUnique: async () => ({
        emailVerifiedAt: overrides?.emailVerifiedAt === undefined ? new Date("2026-12-08T01:00:00.000Z") : overrides.emailVerifiedAt,
      }),
    },
    auditEvent: {
      create: async ({ data }) => {
        audits.push(data);
        return { id: `aud_${audits.length}` };
      },
    },
    customer: {
      findUnique: async () => null,
      findFirst: async () => null,
      findMany: async () => [],
      create: async () => ({} as never),
      update: async () => ({} as never),
    },
    kycVerification: {
      findUnique: async () => null,
      findFirst: async () => null,
      findMany: async () => [],
      create: async () => ({} as never),
      update: async () => ({} as never),
      updateMany: async () => ({ count: 0 }),
    },
  };
}

test("submitPublicGuestConsent rejects non-PENDING_FUND deposits with HTTP 409", async () => {
  for (const status of ["DRAFT", "FUNDED", "CHECKED_IN", "RELEASED", "CANCELLED"]) {
    const res = await submitPublicGuestConsent({
      slug: "villa-azul",
      request: new Request("https://example.com/api/public/deposits/villa-azul", { method: "POST" }),
      body: {
        guestName: "Sofía Ramírez",
        guestEmail: "sofia@example.com",
        guestPhone: "+506 8888 8888",
        acceptedTerms: true,
      },
      session: null,
      db: createPublicConsentMockDb({ status }),
    });
    assert.equal(res.status, 409, `expected 409 for status ${status}`);
  }
});

test("submitPublicGuestConsent locks guestEmail after guest linkage or OTP session", async () => {
  const linkedRes = await submitPublicGuestConsent({
    slug: "villa-azul",
    request: new Request("https://example.com/api/public/deposits/villa-azul", { method: "POST" }),
    body: {
      guestName: "Sofía Ramírez",
      guestEmail: "attacker@example.com",
      guestPhone: "+506 8888 8888",
      acceptedTerms: true,
    },
    session: null,
    db: createPublicConsentMockDb({ guestId: "guest_1", guestEmail: "sofia@example.com" }),
  });
  assert.equal(linkedRes.status, 409);

  const sessionMismatchRes = await submitPublicGuestConsent({
    slug: "villa-azul",
    request: new Request("https://example.com/api/public/deposits/villa-azul", { method: "POST" }),
    body: {
      guestName: "Sofía Ramírez",
      guestEmail: "other@example.com",
      guestPhone: "+506 8888 8888",
      acceptedTerms: true,
    },
    session: {
      userId: "guest_1",
      email: "sofia@example.com",
      role: "GUEST",
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
    db: createPublicConsentMockDb({ guestId: null, guestEmail: "sofia@example.com" }),
  });
  assert.ok(sessionMismatchRes.status === 403 || sessionMismatchRes.status === 409);
});

test("submitPublicGuestConsent rejects version or hash mismatches with HTTP 400", async () => {
  for (const badFields of [
    { termsVersion: "2026-12-cr-v1" },
    { termsHash: "bad-hash" },
    { privacyVersion: "old-privacy" },
    { privacyHash: "1".repeat(64) },
  ]) {
    const res = await submitPublicGuestConsent({
      slug: "villa-azul",
      request: new Request("https://example.com/api/public/deposits/villa-azul", { method: "POST" }),
      body: {
        guestName: "Sofía Ramírez",
        guestEmail: "sofia@example.com",
        guestPhone: "+506 8888 8888",
        acceptedTerms: true,
        ...badFields,
      },
      session: null,
      db: createPublicConsentMockDb(),
    });
    assert.equal(res.status, 400);
  }
});

test("submitPublicGuestConsent stores full ConsentRecord in TERMS_ACCEPTED and returns consentReceipt", async () => {
  const audits: Array<Record<string, unknown>> = [];
  const res = await submitPublicGuestConsent({
    slug: "villa-azul",
    request: new Request("https://example.com/api/public/deposits/villa-azul", {
      method: "POST",
      headers: { "x-forwarded-for": "201.191.10.5", "user-agent": "Mozilla/5.0" },
    }),
    body: {
      guestName: "Sofía Ramírez",
      guestEmail: "SOFIA@EXAMPLE.COM",
      guestPhone: "+506 8888 8888",
      acceptedTerms: true,
      termsVersion: CURRENT_TERMS_VERSION,
      termsHash: CURRENT_TERMS_HASH,
      privacyVersion: CURRENT_PRIVACY_VERSION,
      privacyHash: CURRENT_PRIVACY_HASH,
      consentScope: DEFAULT_CONSENT_SCOPE,
    },
    session: {
      userId: "guest_1",
      email: "sofia@example.com",
      role: "GUEST",
      sessionId: "sess_xyz",
      otpVerifiedAt: "2026-12-08T01:00:00.000Z",
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
    db: createPublicConsentMockDb({ audits }),
  });

  assert.equal(res.status, 200);
  if (res.status !== 200) throw new Error("Expected 200");
  const termsAudit = audits.find((a) => a.eventType === "TERMS_ACCEPTED");
  assert.ok(termsAudit);
  const meta = termsAudit.metadata as Record<string, unknown>;
  assert.equal(meta.termsVersion, CURRENT_TERMS_VERSION);
  assert.equal(meta.termsHash, CURRENT_TERMS_HASH);
  assert.equal(meta.privacyVersion, CURRENT_PRIVACY_VERSION);
  assert.equal(meta.privacyHash, CURRENT_PRIVACY_HASH);
  assert.equal(meta.consentScope, DEFAULT_CONSENT_SCOPE);
  assert.equal(meta.ipAddress, "201.191.10.5");
  assert.equal(meta.userAgent, "Mozilla/5.0");
  assert.equal(meta.userId, "guest_1");
  assert.equal(meta.sessionId, "sess_xyz");
  assert.equal(meta.otpVerifiedAt, "2026-12-08T01:00:00.000Z");
  assert.equal(meta.method, "OTP_VERIFIED_PORTAL");

  const receipt = res.body.consentReceipt;
  assert.equal(receipt.termsVersion, CURRENT_TERMS_VERSION);
  assert.equal(receipt.termsHash, CURRENT_TERMS_HASH);
  assert.equal(receipt.privacyVersion, CURRENT_PRIVACY_VERSION);
  assert.equal(receipt.privacyHash, CURRENT_PRIVACY_HASH);
  assert.equal(typeof receipt.receiptText, "string");
  assert.ok(receipt.receiptText.includes(CURRENT_TERMS_HASH));
});

test("receipt nets always equal the 50/50 policy settlement and stay within 2 micro-units of the on-chain split", async () => {
  const { computeOnChainPolicySplit, computePolicySettlement } = await import("../lib/fee-policy.ts");
  for (const platformFeePercent of [0, 1, 2.5]) {
    for (let cents = 100; cents <= 200_000; cents += 737) {
      const depositAmount = cents / 100;
      for (const share of [0, 0.1, 0.33, 0.5, 0.77, 1]) {
        const retainedAmount = Math.round(depositAmount * share * 100) / 100;
        const r = buildFiscalReceiptBreakdown({ depositAmount, retainedAmount, currency: "USDC", platformFeePercent });
        const p = computePolicySettlement({ depositGross: depositAmount, retainedGross: retainedAmount, platformFeePercent });
        const s = computeOnChainPolicySplit({ balance: depositAmount, platformFeePercent, hostGross: retainedAmount, depositGross: depositAmount });
        assert.equal(r.retainedNetAmount, p.hostNet, `${depositAmount}/${retainedAmount}/${platformFeePercent}`);
        assert.equal(r.refundedNetAmount, p.guestNet, `${depositAmount}/${retainedAmount}/${platformFeePercent}`);
        assert.ok(Math.abs(r.retainedNetAmount - s.hostPayoutAmount) <= 2e-6, `${depositAmount}/${retainedAmount}/${platformFeePercent}`);
        assert.ok(Math.abs(r.refundedNetAmount - s.guestPayoutAmount) <= 2e-6, `${depositAmount}/${retainedAmount}/${platformFeePercent}`);
      }
    }
  }
  // Previously a 100% retention showed the guest receiving 0.000001.
  assert.equal(buildFiscalReceiptBreakdown({ depositAmount: 30.48, retainedAmount: 30.48, currency: "USDC", platformFeePercent: 0 }).refundedNetAmount, 0);
});

test("receipt uses the settled balance and nets when the live escrow differs from the deposit", () => {
  const r = buildFiscalReceiptBreakdown({ depositAmount: 200, retainedAmount: 65, currency: "USDC", platformFeePercent: 1, settledBalance: 190, settledNet: { retained: 60.94725, refunded: 126.58275 } });
  // Fees are deducted on-chain from the 190 actually held, not the 200 deposit.
  assert.equal(r.settledBalance, 190);
  assert.equal(r.platformFee, 1.9);
  assert.equal(r.networkFee, 0.57);
  assert.equal(r.retainedNetAmount, 60.94725);
  assert.equal(r.refundedNetAmount, 126.58275);
  assert.equal(Math.round((r.retainedNetAmount + r.refundedNetAmount + r.platformFee + r.networkFee) * 1e6) / 1e6, 190);
  assert.match(r.summaryText, /Saldo liquidado en escrow: \$190\.00 USD/);
  assert.match(r.summaryText, /Neto recibido por el huésped: \$126\.58 USD/);
  assert.match(r.summaryText, /Neto recibido por el alojamiento: \$60\.95 USD/);
  // Gross claim lines stay deposit-based.
  assert.match(r.summaryText, /Monto bruto devuelto al huésped: \$135\.00 USD/);
  assert.match(r.summaryText, /Monto bruto retenido: \$65\.00 USD/);
});

function printedCents(text: string, label: RegExp): number {
  const match = text.match(new RegExp(`${label.source}[^\\n]*?\\$([\\d,]+\\.\\d{2}) USD`));
  assert.ok(match, `missing line ${label}`);
  return Math.round(Number(match[1].replace(/,/g, "")) * 100);
}

function assertPrintedLinesReconcile(text: string, totalCents: number) {
  const sum = printedCents(text, /Comisión de plataforma/) + printedCents(text, /Comisión de red/)
    + printedCents(text, /Neto recibido por el huésped/) + printedCents(text, /Neto recibido por el alojamiento/);
  assert.equal(sum, totalCents);
}

test("fiscal receipt printed fees and nets reconcile to the settled total at cent precision", () => {
  // 200 / 65 / 1%: independent rounding printed 2.00 + 0.60 + 133.25 + 64.16 = 200.01.
  const derived = buildFiscalReceiptBreakdown({ depositAmount: 200, retainedAmount: 65, currency: "USDC", platformFeePercent: 1 });
  assertPrintedLinesReconcile(derived.summaryText, 20000);
  // Same fixture through the settledNet path used by claim acceptance.
  const settled = buildFiscalReceiptBreakdown({ depositAmount: 200, retainedAmount: 65, currency: "USDC", platformFeePercent: 1, settledBalance: 200, settledNet: { retained: 64.155, refunded: 133.245 } });
  assertPrintedLinesReconcile(settled.summaryText, 20000);
  // Numeric fields stay exact; only the printed text is reconciled.
  assert.equal(settled.retainedNetAmount, 64.155);
  assert.equal(settled.refundedNetAmount, 133.245);
  const other = buildFiscalReceiptBreakdown({ depositAmount: 200, retainedAmount: 65, currency: "USDC", platformFeePercent: 1, settledBalance: 190, settledNet: { retained: 60.94725, refunded: 126.58275 } });
  assertPrintedLinesReconcile(other.summaryText, 19000);
});

test("fiscal receipt reconciles when nothing is retained", () => {
  const full = buildFiscalReceiptBreakdown({ depositAmount: 333.33, retainedAmount: 0, currency: "USDC", platformFeePercent: 1 });
  const sum =
    printedCents(full.summaryText, /Comisión de plataforma/) +
    printedCents(full.summaryText, /Comisión de red/) +
    printedCents(full.summaryText, /Neto recibido por el huésped/) -
    printedCents(full.summaryText, /Incluye adelanto de RentTrust/);
  assert.equal(sum, 33333);
});
