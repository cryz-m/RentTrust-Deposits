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
