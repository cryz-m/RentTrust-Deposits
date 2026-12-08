import assert from "node:assert/strict";
import test from "node:test";
import { signSessionToken } from "../server/auth/session.ts";
import { authorizeAdminToken } from "../server/auth/admin-page-guard.ts";
import {
  buildPaymentIntentTimeline,
  buildReconciliationCsv,
  getPaymentIntentDetail,
  getReconciliationRunDetail,
  listPaymentIntents,
  listPayouts,
  listReconciliationRuns,
  listWebhookEvents,
  parseConsoleFilters,
  type PaymentsConsoleDb,
} from "../server/admin/payments-console.ts";
import { handleReconciliationCsvExport } from "../server/admin/reconciliation-export.ts";
import { REDACTED_VALUE } from "../server/observability/logger.ts";

type Args = Record<string, unknown>;

function createDb(overrides: Partial<Record<string, unknown>> = {}) {
  const calls: Record<string, Args[]> = {};
  const record = (name: string, rows: unknown) => async (args: Args) => {
    (calls[name] ??= []).push(args);
    return rows;
  };
  const db = {
    paymentIntent: {
      findMany: record("intentList", overrides.intents ?? []),
      findUnique: record("intentFind", overrides.intent ?? null),
    },
    payout: { findMany: record("payoutList", overrides.payouts ?? []) },
    webhookEvent: { findMany: record("webhookList", overrides.webhooks ?? []) },
    reconciliationRun: {
      findMany: record("runList", overrides.runs ?? []),
      findUnique: record("runFind", overrides.run ?? null),
    },
  } as unknown as PaymentsConsoleDb;
  return { db, calls };
}

const D = (value: string) => ({ toString: () => value });

const mismatch = {
  category: "PROVIDER_SETTLEMENT",
  type: "AMOUNT_MISMATCH",
  referenceId: "pi_1",
  depositRequestId: "dep_1",
  currency: "USD",
  expected: "10",
  actual: "9",
  details: '=HYPERLINK("http://evil") said "hi", ok',
};

const run = {
  id: "run_1",
  provider: "stripe",
  status: "MISMATCHED",
  periodStart: new Date("2026-02-01T00:00:00Z"),
  periodEnd: new Date("2026-02-02T00:00:00Z"),
  expectedCount: 3,
  matchedCount: 2,
  mismatchCount: 1,
  totalsJson: { expected: "10" },
  mismatchesJson: [mismatch],
  completedAt: new Date("2026-02-02T00:01:00Z"),
  createdAt: new Date("2026-02-02T00:00:00Z"),
};

test("parseConsoleFilters keeps valid values and drops invalid ones", () => {
  const filters = parseConsoleFilters({
    state: "FAILED",
    provider: " stripe ",
    from: "2026-01-01",
    to: "not-a-date",
    deposit: "dep_1",
    user: ["usr_1", "usr_2"],
  });
  assert.equal(filters.state, "FAILED");
  assert.equal(filters.provider, "stripe");
  assert.equal(filters.from?.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(filters.to, undefined);
  assert.equal(filters.depositId, "dep_1");
  assert.equal(filters.userId, "usr_1");
  assert.deepEqual(parseConsoleFilters({}), {});
});

test("listPaymentIntents builds a where clause from filters and serializes rows", async () => {
  const createdAt = new Date("2026-02-01T10:00:00Z");
  const { db, calls } = createDb({
    intents: [
      {
        id: "pi_1",
        depositRequestId: "dep_1",
        userId: "usr_1",
        provider: "stripe",
        method: "CARD",
        fiatCurrency: "CRC",
        fiatAmount: D("1000.5"),
        usdcAmount: D("2"),
        status: "FAILED",
        failureReason: "card_declined",
        createdAt,
        confirmedAt: null,
      },
    ],
  });
  const rows = await listPaymentIntents(
    { state: "FAILED", provider: "stripe", depositId: "dep_1", userId: "usr_1", from: createdAt },
    db,
  );
  assert.deepEqual(calls.intentList[0].where, {
    status: "FAILED",
    provider: "stripe",
    depositRequestId: "dep_1",
    userId: "usr_1",
    createdAt: { gte: createdAt },
  });
  assert.equal(calls.intentList[0].take, 100);
  assert.deepEqual(calls.intentList[0].orderBy, { createdAt: "desc" });
  assert.equal(rows[0].fiatAmount, "1000.5");
  assert.equal(rows[0].createdAt, createdAt.toISOString());
  assert.equal(rows[0].confirmedAt, null);
});

test("an unknown state filter is ignored instead of reaching the database", async () => {
  const { db, calls } = createDb();
  await listPaymentIntents({ state: "DROP_TABLE" }, db);
  assert.deepEqual(calls.intentList[0].where, {});
});

test("listPayouts filters by beneficiary user and never selects account data", async () => {
  const { db, calls } = createDb({
    payouts: [
      {
        id: "po_1",
        depositRequestId: "dep_1",
        provider: "sinpe",
        method: "SINPE",
        status: "FAILED",
        amount: D("50"),
        currency: "CRC",
        retries: 2,
        failureReason: "returned",
        createdAt: new Date("2026-02-01T00:00:00Z"),
        paidAt: null,
        beneficiary: { userId: "usr_9" },
      },
    ],
  });
  const rows = await listPayouts({ userId: "usr_9", state: "FAILED" }, db);
  assert.deepEqual(calls.payoutList[0].where, {
    status: "FAILED",
    beneficiary: { userId: "usr_9" },
  });
  const select = JSON.stringify(calls.payoutList[0].select);
  assert.ok(!select.includes("encryptedAccountData"));
  assert.ok(!select.includes("holderName"));
  assert.equal(rows[0].userId, "usr_9");
  assert.equal(rows[0].amount, "50");
});

test("listWebhookEvents redacts payloads and ignores deposit/user filters", async () => {
  const { db, calls } = createDb({
    webhooks: [
      {
        id: "wh_1",
        provider: "stripe",
        eventId: "evt_1",
        eventType: "payment.failed",
        status: "FAILED",
        signatureVerified: false,
        errorMessage: "bad signature",
        payload: { email: "guest@example.com", amount: 10, note: "ping guest@example.com" },
        createdAt: new Date("2026-02-01T00:00:00Z"),
        processedAt: null,
      },
    ],
  });
  const rows = await listWebhookEvents({ provider: "stripe", depositId: "dep_1", userId: "u" }, db);
  assert.deepEqual(calls.webhookList[0].where, { provider: "stripe" });
  const payload = rows[0].payload as Record<string, unknown>;
  assert.equal(payload.email, REDACTED_VALUE);
  assert.equal(payload.amount, 10);
  assert.ok(!JSON.stringify(rows[0]).includes("guest@example.com"));
});

test("payment intent detail merges timeline, errors and redacted attempt payloads", async () => {
  const { db, calls } = createDb({
    intent: {
      id: "pi_1",
      depositRequestId: "dep_1",
      userId: "usr_1",
      provider: "stripe",
      method: "CARD",
      fiatCurrency: "CRC",
      fiatAmount: D("1000"),
      usdcAmount: D("2"),
      status: "FAILED",
      failureReason: "card_declined",
      createdAt: new Date("2026-02-01T10:00:00Z"),
      confirmedAt: null,
      expiresAt: new Date("2026-02-01T11:00:00Z"),
      attempts: [
        {
          id: "att_1",
          providerEvent: "charge.failed",
          providerStatus: "failed",
          errorMessage: "Declined for guest@example.com",
          rawPayload: {
            apiKey: "sk_live_123",
            card: { last4: "4242" },
            authorization: "Bearer abc",
          },
          createdAt: new Date("2026-02-01T10:05:00Z"),
        },
      ],
      chargebacks: [
        {
          id: "cb_1",
          status: "OPEN",
          amount: D("10"),
          currency: "USD",
          reason: "fraud",
          createdAt: new Date("2026-02-02T00:00:00Z"),
        },
      ],
    },
  });
  const detail = await getPaymentIntentDetail("pi_1", db);
  assert.ok(detail);
  assert.equal((calls.intentFind[0].where as Args).id, "pi_1");
  assert.deepEqual(
    detail.timeline.map((e) => e.type),
    ["INTENT_CREATED", "ATTEMPT", "INTENT_FAILED", "CHARGEBACK"],
  );
  assert.deepEqual(
    detail.errors.map((e) => e.source),
    ["intent", "attempt"],
  );
  assert.ok(!JSON.stringify(detail).includes("guest@example.com"));
  const raw = detail.attempts[0].rawPayload as Record<string, unknown>;
  assert.equal(raw.apiKey, REDACTED_VALUE);
  assert.equal(raw.authorization, REDACTED_VALUE);
  assert.deepEqual(raw.card, { last4: "4242" });
});

test("getPaymentIntentDetail returns null for unknown ids", async () => {
  const { db } = createDb();
  assert.equal(await getPaymentIntentDetail("missing", db), null);
});

test("timeline marks confirmed intents and sorts chronologically", () => {
  const timeline = buildPaymentIntentTimeline({
    createdAt: new Date("2026-02-01T10:00:00Z"),
    confirmedAt: new Date("2026-02-01T10:10:00Z"),
    status: "CONFIRMED",
    attempts: [
      {
        id: "a",
        providerEvent: "ok",
        providerStatus: "paid",
        errorMessage: null,
        createdAt: new Date("2026-02-01T10:05:00Z"),
      },
    ],
    chargebacks: [],
  });
  assert.deepEqual(
    timeline.map((e) => e.type),
    ["INTENT_CREATED", "ATTEMPT", "INTENT_CONFIRMED"],
  );
});

test("listReconciliationRuns filters by status, provider and date", async () => {
  const { db, calls } = createDb({ runs: [run] });
  const rows = await listReconciliationRuns(
    { state: "MISMATCHED", provider: "stripe", from: new Date("2026-02-01T00:00:00Z") },
    db,
  );
  assert.deepEqual(calls.runList[0].where, {
    status: "MISMATCHED",
    provider: "stripe",
    createdAt: { gte: new Date("2026-02-01T00:00:00Z") },
  });
  assert.equal(rows[0].mismatchCount, 1);
  assert.ok(!("mismatchesJson" in rows[0]));
});

test("reconciliation run detail exposes parsed mismatches", async () => {
  const { db } = createDb({ run });
  const detail = await getReconciliationRunDetail("run_1", db);
  assert.equal(detail?.mismatches.length, 1);
  assert.equal(detail?.mismatches[0].type, "AMOUNT_MISMATCH");
  assert.equal(await getReconciliationRunDetail("x", createDb().db), null);
});

test("CSV export escapes quotes/commas and neutralizes formula injection", () => {
  const csv = buildReconciliationCsv([
    {
      id: "run_1",
      provider: "stripe",
      status: "MISMATCHED",
      periodStart: "2026-02-01T00:00:00.000Z",
      periodEnd: "2026-02-02T00:00:00.000Z",
      mismatches: [mismatch],
    },
    {
      id: "run_2",
      provider: "stripe",
      status: "MATCHED",
      periodStart: "2026-02-02T00:00:00.000Z",
      periodEnd: "2026-02-03T00:00:00.000Z",
      mismatches: [],
    },
  ]);
  const lines = csv.trimEnd().split("\n");
  assert.equal(
    lines[0],
    "runId,provider,runStatus,periodStart,periodEnd,category,type,referenceId,depositRequestId,currency,expected,actual,details",
  );
  assert.ok(lines[1].endsWith(`"'=HYPERLINK(""http://evil"") said ""hi"", ok"`));
  assert.equal(
    lines[2],
    "run_2,stripe,MATCHED,2026-02-02T00:00:00.000Z,2026-02-03T00:00:00.000Z,,,,,,,,",
  );
});

test("authorizeAdminToken rejects anonymous, tampered and non-admin sessions", () => {
  const base = { userId: "u1", email: "a@example.com" };
  assert.deepEqual(authorizeAdminToken(undefined), { ok: false, reason: "unauthenticated" });
  assert.deepEqual(authorizeAdminToken("garbage.token"), { ok: false, reason: "unauthenticated" });
  assert.deepEqual(authorizeAdminToken(signSessionToken({ ...base, role: "HOST" })), {
    ok: false,
    reason: "forbidden",
  });
  assert.deepEqual(authorizeAdminToken(signSessionToken({ ...base, role: "GUEST" })), {
    ok: false,
    reason: "forbidden",
  });
  const ok = authorizeAdminToken(signSessionToken({ ...base, role: "ADMIN_MEDIATOR" }));
  assert.equal(ok.ok, true);
});

function csvRequest(role: "HOST" | "ADMIN_MEDIATOR" | null, query = "") {
  const headers: Record<string, string> = {};
  if (role) {
    const token = signSessionToken({ userId: "u1", email: "a@example.com", role });
    headers.cookie = `rt_session=${encodeURIComponent(token)}`;
  }
  return new Request(`http://localhost/api/admin/reconciliation/export${query}`, { headers });
}

test("CSV export handler: 401 anonymous, 403 non-admin, 200 admin with attachment", async () => {
  const { db, calls } = createDb({ runs: [run] });
  assert.equal((await handleReconciliationCsvExport(csvRequest(null), { db })).status, 401);
  const forbidden = await handleReconciliationCsvExport(csvRequest("HOST"), { db });
  assert.equal(forbidden.status, 403);
  assert.ok(!(await forbidden.text()).includes("run_1"));
  assert.equal(Object.keys(calls).length, 0, "unauthorized requests must not touch the database");

  const ok = await handleReconciliationCsvExport(
    csvRequest("ADMIN_MEDIATOR", "?state=MISMATCHED"),
    {
      db,
    },
  );
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(
    ok.headers.get("content-disposition") ?? "",
    /attachment; filename="reconciliation-/,
  );
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.ok((await ok.text()).includes("run_1"));
  assert.equal((calls.runList[0].where as Args).status, "MISMATCHED");
});

test("console service exposes no write operations", async () => {
  const mod = await import("../server/admin/payments-console.ts");
  const writers = Object.keys(mod).filter((k) =>
    /^(create|update|delete|retry|cancel|refund|mark)/i.test(k),
  );
  assert.deepEqual(writers, []);
});
