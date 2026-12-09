import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import {
  ESCROW_UNAUTHORIZED_RECIPIENT_ALERT_EVENT,
  auditResolveDisputeRecipients,
  fetchResolveTxPayoutRecipients,
  getAllowedResolveRecipients,
  reconcileResolvedDisputeRecipients,
} from "../server/deposits/resolve-recipient-audit.ts";

const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const TX_HASH = "a".repeat(64);
const TX_HASH_2 = "b".repeat(64);
const NO_WAIT_RETRY = { retryDelaysMs: [0, 0] };

const HOST_ADDR = Keypair.random().publicKey();
const GUEST_ADDR = Keypair.random().publicKey();
const PLATFORM_ADDR = Keypair.random().publicKey();
const UNKNOWN_ADDR = Keypair.random().publicKey();
const TW_FEE_ADDR_1 = Keypair.random().publicKey();
const TW_FEE_ADDR_2 = Keypair.random().publicKey();

function makeEffectsResponse(records: Array<Record<string, unknown>>) {
  return { _embedded: { records } };
}

function createInMemoryAuditDb(escrowRecords: Array<Record<string, unknown>> = []) {
  const auditEvents: Array<Record<string, unknown>> = [];
  let nextId = 1;

  const db = {
    auditEvent: {
      findMany: async (args: {
        where: { depositRequestId: string; eventType: string };
      }) => {
        return auditEvents.filter(
          (ev) =>
            ev.depositRequestId === args.where.depositRequestId &&
            ev.eventType === args.where.eventType,
        );
      },
      create: async (args: { data: Record<string, unknown> }) => {
        const row = { id: `audit_${nextId++}`, ...args.data };
        auditEvents.push(row);
        return row;
      },
    },
    escrowRecord: {
      findMany: async () => escrowRecords as never,
    },
  };

  return { db, auditEvents };
}

test("getAllowedResolveRecipients includes parties, platform, TRUSTLESS_WORK_FEE_ADDRESS, and extraAllowed", () => {
  const prev = process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  process.env.TRUSTLESS_WORK_FEE_ADDRESS = ` ${TW_FEE_ADDR_1} , , ${TW_FEE_ADDR_2} `;

  try {
    const extra = Keypair.random().publicKey();
    const allowed = getAllowedResolveRecipients(
      {
        approverAddress: HOST_ADDR,
        serviceProviderAddress: GUEST_ADDR,
        platformAddress: PLATFORM_ADDR,
      },
      [extra],
    );

    assert.equal(allowed.has(HOST_ADDR), true);
    assert.equal(allowed.has(GUEST_ADDR), true);
    assert.equal(allowed.has(PLATFORM_ADDR), true);
    assert.equal(allowed.has(TW_FEE_ADDR_1), true);
    assert.equal(allowed.has(TW_FEE_ADDR_2), true);
    assert.equal(allowed.has(extra), true);
    assert.equal(allowed.size, 6);
  } finally {
    if (prev === undefined) delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;
    else process.env.TRUSTLESS_WORK_FEE_ADDRESS = prev;
  }
});

test("normal split paying host, guest, and platform returns ok: true with no alerts and ignores non-USDC effects", async () => {
  const prev = process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;

  try {
    const { db, auditEvents } = createInMemoryAuditDb();
    const capturedErrors: Array<{ error: unknown; context?: Record<string, unknown> }> = [];
    const OTHER_ISSUER = Keypair.random().publicKey();

    const fetchFn = (async (input: string | URL | Request) => {
      assert.equal(
        String(input),
        `https://horizon.test/transactions/${TX_HASH}/effects?limit=200`,
      );
      return Response.json(
        makeEffectsResponse([
          {
            type: "account_credited",
            account: HOST_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "39.4800000",
          },
          {
            type: "account_credited",
            account: GUEST_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "59.2200000",
          },
          {
            type: "account_credited",
            account: PLATFORM_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "1.0000000",
          },
          // Non-USDC effects to an unrelated address must be ignored
          {
            type: "account_credited",
            account: UNKNOWN_ADDR,
            asset_type: "native",
            amount: "0.5000000",
          },
          {
            type: "account_credited",
            account: UNKNOWN_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "EURC",
            asset_issuer: USDC_ISSUER,
            amount: "10.0000000",
          },
          {
            type: "account_credited",
            account: UNKNOWN_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: OTHER_ISSUER,
            amount: "10.0000000",
          },
          {
            type: "account_debited",
            account: UNKNOWN_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "100.0000000",
          },
        ]),
      );
    }) as typeof fetch;

    const result = await auditResolveDisputeRecipients(
      {
        depositRequestId: "dep_1",
        contractId: "C_1",
        txHash: TX_HASH,
        approverAddress: HOST_ADDR,
        serviceProviderAddress: GUEST_ADDR,
        platformAddress: PLATFORM_ADDR,
        assetCode: "USDC",
        assetIssuer: USDC_ISSUER,
      },
      {
        db,
        fetchFn,
        horizonUrl: "https://horizon.test",
        retry: NO_WAIT_RETRY,
        captureError: async (error, context) => {
          capturedErrors.push({ error, context });
          return { logged: true, sentrySent: false };
        },
      },
    );

    assert.equal(result.ok, true);
    assert.equal(result.txHash, TX_HASH);
    assert.deepEqual(result.unauthorizedRecipients, []);
    assert.deepEqual(result.observedRecipients, [HOST_ADDR, GUEST_ADDR, PLATFORM_ADDR]);
    assert.equal(capturedErrors.length, 0);
    assert.equal(auditEvents.length, 0);
  } finally {
    if (prev === undefined) delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;
    else process.env.TRUSTLESS_WORK_FEE_ADDRESS = prev;
  }
});

test("resolution paying an unknown G-address triggers captureServerError and writes ESCROW_UNAUTHORIZED_RECIPIENT_ALERT AuditEvent", async () => {
  const prev = process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  const prevDsn = process.env.SENTRY_DSN;
  delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  delete process.env.SENTRY_DSN;

  const originalError = console.error;
  const loggedLines: string[] = [];
  console.error = (msg?: unknown) => {
    loggedLines.push(String(msg));
  };

  try {
    const { db, auditEvents } = createInMemoryAuditDb();
    const fetchFn = (async () =>
      Response.json(
        makeEffectsResponse([
          {
            type: "account_credited",
            account: HOST_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "20.0000000",
          },
          {
            type: "account_credited",
            account: UNKNOWN_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "80.0000000",
          },
        ]),
      )) as typeof fetch;

    const result = await auditResolveDisputeRecipients(
      {
        depositRequestId: "dep_2",
        contractId: "C_2",
        txHash: TX_HASH,
        approverAddress: HOST_ADDR,
        serviceProviderAddress: GUEST_ADDR,
        platformAddress: PLATFORM_ADDR,
        assetCode: "USDC",
        assetIssuer: USDC_ISSUER,
      },
      {
        db,
        fetchFn,
        horizonUrl: "https://horizon.test",
        retry: NO_WAIT_RETRY,
      },
    );

    assert.equal(result.ok, false);
    assert.deepEqual(result.unauthorizedRecipients, [UNKNOWN_ADDR]);
    assert.deepEqual(result.observedRecipients, [HOST_ADDR, UNKNOWN_ADDR]);

    // Verify real captureServerError logged structured alert with no PII redaction of key fields
    assert.equal(loggedLines.length, 1);
    const parsedLog = JSON.parse(loggedLines[0]) as Record<string, unknown>;
    assert.equal(parsedLog.level, "error");
    assert.equal(parsedLog.event, "escrow_unauthorized_resolve_recipient");
    assert.equal(parsedLog.depositRequestId, "dep_2");
    assert.equal(parsedLog.contractId, "C_2");
    assert.equal(parsedLog.txHash, TX_HASH);
    assert.deepEqual(parsedLog.unauthorizedRecipients, [UNKNOWN_ADDR]);
    assert.deepEqual(parsedLog.allowedRecipients, [HOST_ADDR, GUEST_ADDR, PLATFORM_ADDR]);

    // Verify AuditEvent written
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0].depositRequestId, "dep_2");
    assert.equal(auditEvents[0].eventType, ESCROW_UNAUTHORIZED_RECIPIENT_ALERT_EVENT);
    assert.deepEqual(auditEvents[0].metadata, {
      contractId: "C_2",
      txHash: TX_HASH,
      unauthorizedRecipients: [UNKNOWN_ADDR],
      observedRecipients: [HOST_ADDR, UNKNOWN_ADDR],
      allowedRecipients: [HOST_ADDR, GUEST_ADDR, PLATFORM_ADDR],
    });
  } finally {
    console.error = originalError;
    if (prev === undefined) delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;
    else process.env.TRUSTLESS_WORK_FEE_ADDRESS = prev;
    if (prevDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = prevDsn;
  }
});

test("re-auditing the same depositRequestId and txHash is idempotent and does not duplicate AuditEvent", async () => {
  const prev = process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;

  try {
    const { db, auditEvents } = createInMemoryAuditDb();
    let captureCount = 0;

    const fetchFn = (async () =>
      Response.json(
        makeEffectsResponse([
          {
            type: "account_credited",
            account: UNKNOWN_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "50.0000000",
          },
        ]),
      )) as typeof fetch;

    const deps = {
      db,
      fetchFn,
      horizonUrl: "https://horizon.test",
      retry: NO_WAIT_RETRY,
      captureError: async () => {
        captureCount += 1;
        return { logged: true as const, sentrySent: false };
      },
    };

    const baseInput = {
      depositRequestId: "dep_3",
      contractId: "C_3",
      approverAddress: HOST_ADDR,
      serviceProviderAddress: GUEST_ADDR,
      platformAddress: PLATFORM_ADDR,
      assetCode: "USDC",
      assetIssuer: USDC_ISSUER,
    };

    const first = await auditResolveDisputeRecipients({ ...baseInput, txHash: TX_HASH }, deps);
    const second = await auditResolveDisputeRecipients({ ...baseInput, txHash: TX_HASH }, deps);

    assert.equal(first.ok, false);
    assert.equal(second.ok, false);
    assert.equal(auditEvents.length, 1);
    assert.equal(captureCount, 1);

    // Different txHash for same deposit still records a distinct alert
    const third = await auditResolveDisputeRecipients({ ...baseInput, txHash: TX_HASH_2 }, deps);
    assert.equal(third.ok, false);
    assert.equal(auditEvents.length, 2);
    assert.equal(captureCount, 2);
  } finally {
    if (prev === undefined) delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;
    else process.env.TRUSTLESS_WORK_FEE_ADDRESS = prev;
  }
});

test("TRUSTLESS_WORK_FEE_ADDRESS env allowlist permits fee recipient without alert", async () => {
  const prev = process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  process.env.TRUSTLESS_WORK_FEE_ADDRESS = `${TW_FEE_ADDR_1},${TW_FEE_ADDR_2}`;

  try {
    const { db, auditEvents } = createInMemoryAuditDb();
    let captureCount = 0;

    const fetchFn = (async () =>
      Response.json(
        makeEffectsResponse([
          {
            type: "account_credited",
            account: HOST_ADDR,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "49.0000000",
          },
          {
            type: "account_credited",
            account: TW_FEE_ADDR_2,
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            amount: "0.3000000",
          },
        ]),
      )) as typeof fetch;

    const result = await auditResolveDisputeRecipients(
      {
        depositRequestId: "dep_4",
        contractId: "C_4",
        txHash: TX_HASH,
        approverAddress: HOST_ADDR,
        serviceProviderAddress: GUEST_ADDR,
        platformAddress: PLATFORM_ADDR,
        assetCode: "USDC",
        assetIssuer: USDC_ISSUER,
      },
      {
        db,
        fetchFn,
        horizonUrl: "https://horizon.test",
        retry: NO_WAIT_RETRY,
        captureError: async () => {
          captureCount += 1;
          return { logged: true as const, sentrySent: false };
        },
      },
    );

    assert.equal(result.ok, true);
    assert.deepEqual(result.unauthorizedRecipients, []);
    assert.equal(captureCount, 0);
    assert.equal(auditEvents.length, 0);
  } finally {
    if (prev === undefined) delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;
    else process.env.TRUSTLESS_WORK_FEE_ADDRESS = prev;
  }
});

test("fetchResolveTxPayoutRecipients retries Horizon 429 and 5xx responses", async () => {
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    if (calls === 1) return Response.json({}, { status: 429 });
    if (calls === 2) return Response.json({}, { status: 503 });
    return Response.json(
      makeEffectsResponse([
        {
          type: "account_credited",
          account: GUEST_ADDR,
          asset_type: "credit_alphanum4",
          asset_code: "USDC",
          asset_issuer: USDC_ISSUER,
          amount: "100.0000000",
        },
      ]),
    );
  }) as typeof fetch;

  const recipients = await fetchResolveTxPayoutRecipients(TX_HASH, {
    fetchFn,
    horizonUrl: "https://horizon.test",
    retry: NO_WAIT_RETRY,
    assetCode: "USDC",
    assetIssuer: USDC_ISSUER,
  });

  assert.equal(calls, 3);
  assert.deepEqual(recipients, [
    { to: GUEST_ADDR, amount: "100.0000000", effectType: "account_credited" },
  ]);
});

test("reconcileResolvedDisputeRecipients audits resolved escrows and handles Horizon 404/errors cleanly", async () => {
  const prev = process.env.TRUSTLESS_WORK_FEE_ADDRESS;
  delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;

  const HASH_OK = "1".repeat(64);
  const HASH_ALERT = "2".repeat(64);
  const HASH_404 = "3".repeat(64);

  try {
    const { db, auditEvents } = createInMemoryAuditDb([
      {
        depositRequestId: "dep_ok",
        contractId: "C_OK",
        releaseTxHash: HASH_OK,
        resolvedAt: new Date("2026-12-01T00:00:00Z"),
        approverAddress: HOST_ADDR,
        serviceProviderAddress: GUEST_ADDR,
        platformAddress: PLATFORM_ADDR,
        assetCode: "USDC",
        assetIssuer: USDC_ISSUER,
      },
      {
        depositRequestId: "dep_alert",
        contractId: "C_ALERT",
        releaseTxHash: HASH_ALERT,
        resolvedAt: new Date("2026-12-02T00:00:00Z"),
        approverAddress: HOST_ADDR,
        serviceProviderAddress: GUEST_ADDR,
        platformAddress: PLATFORM_ADDR,
        assetCode: "USDC",
        assetIssuer: USDC_ISSUER,
      },
      {
        depositRequestId: "dep_404",
        contractId: "C_404",
        releaseTxHash: HASH_404,
        resolvedAt: new Date("2026-12-03T00:00:00Z"),
        approverAddress: HOST_ADDR,
        serviceProviderAddress: GUEST_ADDR,
        platformAddress: PLATFORM_ADDR,
        assetCode: "USDC",
        assetIssuer: USDC_ISSUER,
      },
    ]);

    const captureCalls: Array<Record<string, unknown>> = [];
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes(HASH_OK)) {
        return Response.json(
          makeEffectsResponse([
            {
              type: "account_credited",
              account: HOST_ADDR,
              asset_type: "credit_alphanum4",
              asset_code: "USDC",
              asset_issuer: USDC_ISSUER,
              amount: "50.0000000",
            },
          ]),
        );
      }
      if (url.includes(HASH_ALERT)) {
        return Response.json(
          makeEffectsResponse([
            {
              type: "account_credited",
              account: UNKNOWN_ADDR,
              asset_type: "credit_alphanum4",
              asset_code: "USDC",
              asset_issuer: USDC_ISSUER,
              amount: "50.0000000",
            },
          ]),
        );
      }
      return Response.json({ title: "Resource Missing" }, { status: 404 });
    }) as typeof fetch;

    const summary = await reconcileResolvedDisputeRecipients({
      db,
      fetchFn,
      horizonUrl: "https://horizon.test",
      retry: NO_WAIT_RETRY,
      captureError: async (_err, ctx) => {
        if (ctx) captureCalls.push(ctx);
        return { logged: true as const, sentrySent: false };
      },
    });

    assert.equal(summary.checked, 2);
    assert.equal(summary.alerts, 1);
    assert.equal(summary.errors.length, 1);
    assert.equal(summary.errors[0].depositRequestId, "dep_404");
    assert.equal(summary.errors[0].contractId, "C_404");
    assert.equal(summary.errors[0].txHash, HASH_404);
    assert.match(summary.errors[0].message, /404/);
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0].depositRequestId, "dep_alert");
    assert.equal(captureCalls.length, 1);
    assert.equal(captureCalls[0].depositRequestId, "dep_alert");
  } finally {
    if (prev === undefined) delete process.env.TRUSTLESS_WORK_FEE_ADDRESS;
    else process.env.TRUSTLESS_WORK_FEE_ADDRESS = prev;
  }
});
