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
  assert.equal(fullRefund.custodyLabel, "Garantía en custodia (exenta de IVA)");
  assert.equal(fullRefund.refundedAmount, 250);
  assert.equal(fullRefund.invoiceNotice, null);

  const partial = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount: 75, currency: "USDC" });
  assert.equal(partial.refundedAmount, 175);
  assert.ok(partial.invoiceNotice?.includes("El alojamiento debe emitir factura electrónica por el monto retenido"));
  assert.ok(partial.summaryText.includes("Garantía en custodia (exenta de IVA)"));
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
  assert.equal(r.networkFee, 0.75);
  // 246.75 net, 30% retained.
  assert.equal(r.retainedNetAmount, 74.025);
  assert.equal(r.refundedNetAmount, 172.725);
  assert.match(r.summaryText, /Comisión de plataforma \(1%\)/);
  assert.match(r.summaryText, /Trustless Work \(0\.3%\)/);
  assert.match(r.summaryText, /Neto recibido por el alojamiento/);

  const noFees = buildFiscalReceiptBreakdown({ depositAmount: 250, retainedAmount: 0, currency: "USDC" });
  assert.doesNotMatch(noFees.summaryText, /Comisión/);
});

test("receipt nets always equal the escrow split, never a rounding unit apart", async () => {
  const { splitDistributable } = await import("../lib/escrow-fees.ts");
  for (const platformFeePercent of [0, 1, 2.5]) {
    for (let cents = 100; cents <= 200_000; cents += 737) {
      const depositAmount = cents / 100;
      for (const share of [0, 0.1, 0.33, 0.5, 0.77, 1]) {
        const retainedAmount = Math.round(depositAmount * share * 100) / 100;
        const r = buildFiscalReceiptBreakdown({ depositAmount, retainedAmount, currency: "USDC", platformFeePercent });
        const s = splitDistributable({ balance: depositAmount, platformFeePercent, hostGross: retainedAmount, depositGross: depositAmount });
        assert.equal(r.retainedNetAmount, s.hostNet, `${depositAmount}/${retainedAmount}/${platformFeePercent}`);
        assert.equal(r.refundedNetAmount, s.guestNet, `${depositAmount}/${retainedAmount}/${platformFeePercent}`);
      }
    }
  }
  // Previously a 100% retention showed the guest receiving 0.000001.
  assert.equal(buildFiscalReceiptBreakdown({ depositAmount: 30.48, retainedAmount: 30.48, currency: "USDC", platformFeePercent: 0 }).refundedNetAmount, 0);
});

test("receipt uses the settled on-chain nets when given (live balance can differ from the deposit)", () => {
  const r = buildFiscalReceiptBreakdown({ depositAmount: 200, retainedAmount: 65, currency: "USDC", platformFeePercent: 1, settledNet: { retained: 64.1, refunded: 133.2 } });
  assert.equal(r.retainedNetAmount, 64.1);
  assert.equal(r.refundedNetAmount, 133.2);
  assert.match(r.summaryText, /Neto recibido por el huésped: \$133\.20 USD/);
  assert.match(r.summaryText, /Neto recibido por el alojamiento: \$64\.10 USD/);
  // Gross lines stay gross.
  assert.match(r.summaryText, /Monto devuelto al huésped: \$135\.00 USD/);
});
