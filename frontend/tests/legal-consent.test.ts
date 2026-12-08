import assert from "node:assert/strict";
import test from "node:test";
import { CURRENT_TERMS_VERSION, buildConsentRecord, buildFiscalReceiptBreakdown } from "../lib/legal-cr.ts";
import { EscrowServiceError, fundDepositEscrow, type EscrowDeps } from "../server/deposits/escrow.ts";

test("buildConsentRecord extracts forwarded IP, user agent, timestamp, and terms version", () => {
  const request = new Request("https://example.com/api/public/deposits/villa-azul", {
    method: "POST",
    headers: { "x-forwarded-for": "201.191.10.5, 10.0.0.1", "user-agent": "RentTrustTest/1.0" },
  });
  const record = buildConsentRecord({ request });
  assert.equal(record.termsVersion, CURRENT_TERMS_VERSION);
  assert.equal(record.ipAddress, "201.191.10.5");
  assert.equal(record.userAgent, "RentTrustTest/1.0");
  assert.ok(!Number.isNaN(Date.parse(record.acceptedAt)));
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
  assert.equal(r.platformFeeIvaRate, 0.13);
  assert.equal(r.platformFeeSubtotal, 2.212389);
  assert.equal(r.platformFeeIva, 0.287611);
  assert.equal(r.networkFee, 0.75);
  // 246.75 net, 30% retained.
  assert.equal(r.retainedNetAmount, 74.025);
  assert.equal(r.refundedNetAmount, 172.725);
  assert.match(r.summaryText, /Comisión de plataforma \(1%\)/);
  assert.match(r.summaryText, /IVA 13% incluido/);
  assert.match(r.summaryText, /Trustless Work \(0\.3%\)/);
  assert.match(r.summaryText, /Neto recibido por el alojamiento/);

  const noFees = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount: 0, currency: "USDC" });
  assert.doesNotMatch(noFees.summaryText, /Comisión/);
});
