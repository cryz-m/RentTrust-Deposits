import assert from "node:assert/strict";
import test from "node:test";
import { sendTransactionalNotification } from "../server/notifications/service.ts";
import { renderNotificationEmail, type NotificationTemplate } from "../server/notifications/templates.ts";

const TEMPLATES: NotificationTemplate[] = [
  "OTP_VERIFICATION",
  "DEPOSIT_FUNDED",
  "ARRIVAL_WINDOW_OPEN",
  "CHECKOUT_REVIEW_REMINDER",
  "CLAIM_PROPOSED",
  "DISPUTE_RESOLVED",
  "DEPOSIT_RELEASED",
  "CLAIM_ACCEPTED_BY_GUEST",
  "CLAIM_ACCEPTED_RECEIPT",
  "CLAIM_DISPUTED_BY_GUEST",
  "CLAIM_ESCALATED",
];

test("renderNotificationEmail renders every template in es and en with branding and action link", () => {
  const prevUrl = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = "https://app.renttrust.test/";
  try {
    for (const template of TEMPLATES) {
      for (const locale of ["es", "en"] as const) {
        const rendered = renderNotificationEmail({
          template,
          locale,
          data: { code: "123456", amount: "250", currency: "USDC", propertyName: "Casa Sol", depositSlug: "casa-sol", claimedAmount: "50", hostAmount: "50", guestAmount: "200", reason: "Broken glass" },
        });
        assert.ok(rendered.subject.length > 0);
        assert.ok(rendered.html.includes("RentTrust"));
        assert.ok(rendered.html.includes("https://app.renttrust.test/"));
        assert.ok(rendered.text.includes("https://app.renttrust.test/"));
        // OTP goes to /login and the host-only checkout reminder to /dashboard; the rest point at the deposit page.
        if (template !== "OTP_VERIFICATION" && template !== "CHECKOUT_REVIEW_REMINDER") assert.ok(rendered.text.includes("https://app.renttrust.test/d/casa-sol"), `${template} links to the guest deposit page`);
      }
    }
  } finally {
    process.env.NEXT_PUBLIC_APP_URL = prevUrl;
  }
});

test("sendTransactionalNotification uses simulated fallback, reports SIMULATED and logs AuditEvent when API key is unset", async () => {
  const prevKey = process.env.EMAIL_PROVIDER_API_KEY;
  process.env.EMAIL_PROVIDER_API_KEY = "replace-with-email-provider-api-key";
  const audits: Array<Record<string, unknown>> = [];
  try {
    const res = await sendTransactionalNotification(
      { to: "guest@example.com", template: "DEPOSIT_FUNDED", depositRequestId: "dep_1", data: { amount: "250", currency: "USDC" } },
      { db: { auditEvent: { create: async ({ data }) => audits.push(data) } } },
    );
    assert.equal(res.ok, true);
    assert.equal(res.mode, "simulated");
    // A simulated email is never reported as SENT.
    assert.equal(res.status, "SIMULATED");
    assert.equal(audits.length, 1);
    assert.equal(audits[0].eventType, "NOTIFICATION_SIMULATED");
    assert.equal(audits[0].depositRequestId, "dep_1");
    assert.deepEqual(audits[0].metadata, { recipient: "guest@example.com", template: "DEPOSIT_FUNDED", channel: "EMAIL", providerMessageId: null, mode: "simulated" });
  } finally {
    process.env.EMAIL_PROVIDER_API_KEY = prevKey;
  }
});

test("sendTransactionalNotification delivers via Resend API and logs SENT or FAILED AuditEvent", async () => {
  const prevKey = process.env.EMAIL_PROVIDER_API_KEY;
  process.env.EMAIL_PROVIDER_API_KEY = "re_test_key_123";
  const audits: Array<Record<string, unknown>> = [];
  const db = { auditEvent: { create: async ({ data }: { data: Record<string, unknown> }) => audits.push(data) } };
  try {
    const okRes = await sendTransactionalNotification(
      { to: "host@example.com", template: "DISPUTE_RESOLVED", depositRequestId: "dep_2", locale: "en", data: { hostAmount: "50", guestAmount: "150" } },
      { db, fetch: async () => new Response(JSON.stringify({ id: "msg_resend_1" }), { status: 200 }) },
    );
    assert.equal(okRes.ok, true);
    assert.equal(okRes.mode, "resend");
    assert.equal(okRes.providerMessageId, "msg_resend_1");
    assert.equal(audits[0].eventType, "NOTIFICATION_SENT");

    const failRes = await sendTransactionalNotification(
      { to: "guest@example.com", template: "CLAIM_PROPOSED", depositRequestId: "dep_2", data: { claimedAmount: "50" } },
      { db, fetch: async () => new Response("bad", { status: 502 }) },
    );
    assert.equal(failRes.ok, false);
    assert.equal(failRes.status, "FAILED");
    assert.equal(audits[1].eventType, "NOTIFICATION_FAILED");
  } finally {
    process.env.EMAIL_PROVIDER_API_KEY = prevKey;
  }
});

test("deposit emails link to the shareable /d/ guest page", async () => {
  const { renderNotificationEmail } = await import("../server/notifications/templates.ts");
  for (const template of ["DEPOSIT_FUNDED", "ARRIVAL_WINDOW_OPEN", "CLAIM_PROPOSED", "DISPUTE_RESOLVED", "DEPOSIT_RELEASED"] as const) {
    for (const locale of ["es", "en"] as const) {
      const mail = renderNotificationEmail({ template, locale, data: { depositSlug: "casa-sol-abc123" } });
      assert.match(mail.html, /\/d\/casa-sol-abc123"/, `${template}/${locale}`);
      assert.doesNotMatch(mail.html, /\/deposit\//, `${template}/${locale}`);
    }
  }
  const noSlug = renderNotificationEmail({ template: "DEPOSIT_FUNDED", data: {} });
  assert.match(noSlug.html, /\/dashboard"/);
});

test("renderNotificationEmail includes the fiscal receipt when provided", () => {
  const rendered = renderNotificationEmail({ template: "DEPOSIT_RELEASED", locale: "es", data: { amount: "246.75", currency: "USDC", depositSlug: "casa-sol", receipt: "Neto recibido por el huésped: 246.75 USDC" } });
  assert.ok(rendered.text.includes("Neto recibido por el huésped: 246.75 USDC"));
  assert.ok(rendered.html.includes("<pre"));
});

test("CLAIM_ACCEPTED_RECEIPT renders the guest receipt in Spanish and English", async () => {
  const { renderNotificationEmail } = await import("../server/notifications/templates.ts");
  const data = { claimedAmount: 65, amount: 133.245, currency: "USDC", depositSlug: "villa-azul", receipt: "Monto devuelto al huésped: $135.00 USD" };
  const es = renderNotificationEmail({ template: "CLAIM_ACCEPTED_RECEIPT", data });
  assert.match(es.subject, /Reclamo liquidado — tu comprobante \(133\.245 USDC\)/);
  assert.match(es.text, /Aceptaste el reclamo por 65 USDC/);
  assert.match(es.text, /Monto devuelto al huésped: \$135\.00 USD/);
  assert.match(es.html, /\/d\/villa-azul"/);
  const enData = { ...data, receipt: "Guest net received: 133.245 USDC" };
  const en = renderNotificationEmail({ template: "CLAIM_ACCEPTED_RECEIPT", locale: "en", data: enData });
  assert.match(en.subject, /Claim settled — your receipt/);
  assert.match(en.text, /You accepted the 65 USDC claim/);
  assert.match(en.text, /Guest net received: 133\.245 USDC/);
  // The English body must not fall back to the Spanish copy or receipt block.
  assert.doesNotMatch(en.text, /Aceptaste el reclamo/);
  assert.doesNotMatch(en.text, /Monto devuelto al huésped/);
});

test("sendTransactionalNotification aborts a hanging fetch after timeoutMs and reports FAILED", async () => {
  const audits: Array<Record<string, unknown>> = [];
  const db = { auditEvent: { create: async ({ data }: { data: Record<string, unknown> }) => audits.push(data) } };
  const hangingFetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("Request aborted")));
    })) as typeof fetch;

  const res = await sendTransactionalNotification(
    { to: "guest@example.com", template: "DEPOSIT_FUNDED", depositRequestId: "dep_timeout" },
    {
      db,
      env: { EMAIL_PROVIDER_API_KEY: "re_test_key_123" },
      fetch: hangingFetch,
      timeoutMs: 10,
    },
  );
  assert.equal(res.ok, false);
  assert.equal(res.status, "FAILED");
  assert.equal(res.mode, "resend");
  assert.match(String(res.error), /abort/i);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].eventType, "NOTIFICATION_FAILED");
});
