import assert from "node:assert/strict";
import test from "node:test";
import { captureServerError, logStructured, parseSentryDsn } from "../server/observability/logger.ts";

test("logStructured emits single-line JSON with standard fields and context", () => {
  const originalInfo = console.info;
  const lines: string[] = [];
  console.info = (msg?: unknown) => {
    lines.push(String(msg));
  };

  try {
    const entry = logStructured("info", "cron_auto_release_completed", { processed: 3, errorCount: 0 });
    assert.equal(entry.level, "info");
    assert.equal(entry.event, "cron_auto_release_completed");
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    assert.equal(parsed.processed, 3);
    assert.equal(parsed.errorCount, 0);
    assert.ok(typeof parsed.timestamp === "string");
    assert.ok(typeof parsed.env === "string");
  } finally {
    console.info = originalInfo;
  }
});

test("parseSentryDsn parses valid DSNs and rejects invalid ones", () => {
  assert.equal(parseSentryDsn(undefined), null);
  assert.equal(parseSentryDsn(""), null);
  assert.equal(parseSentryDsn("not-a-url"), null);

  const parsed = parseSentryDsn("https://pubKey123@o456.ingest.sentry.io/789");
  assert.deepEqual(parsed, {
    endpoint: "https://o456.ingest.sentry.io/api/789/store/",
    authHeader: "Sentry sentry_version=7, sentry_client=renttrust-logger/1.0, sentry_key=pubKey123",
    projectId: "789",
  });
});

test("captureServerError logs structured error and posts to Sentry when SENTRY_DSN is set", async () => {
  const prevDsn = process.env.SENTRY_DSN;
  const originalError = console.error;
  const errorLines: string[] = [];
  console.error = (msg?: unknown) => {
    errorLines.push(String(msg));
  };

  try {
    delete process.env.SENTRY_DSN;
    const withoutDsn = await captureServerError(new Error("local failure"), { depositId: "dep_1" });
    assert.deepEqual(withoutDsn, { logged: true, sentrySent: false });

    process.env.SENTRY_DSN = "https://pubKey123@o456.ingest.sentry.io/789";
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      requests.push({ url: String(input), init });
      return new Response(null, { status: 200 });
    };

    const withDsn = await captureServerError(new Error("boom"), { depositId: "dep_2" }, mockFetch);
    assert.deepEqual(withDsn, { logged: true, sentrySent: true });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://o456.ingest.sentry.io/api/789/store/");
    assert.equal(errorLines.length, 2);
  } finally {
    console.error = originalError;
    if (prevDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = prevDsn;
  }
});
