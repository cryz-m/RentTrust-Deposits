import assert from "node:assert/strict";
import test from "node:test";
import {
  REDACTED_VALUE,
  captureServerError,
  logStructured,
  scrubSensitive,
} from "../server/observability/logger.ts";

test("scrubSensitive redacts sensitive keys and free-text identifiers recursively", () => {
  const input = {
    email: "guest@example.com",
    nested: {
      accessToken: "tok_live_123",
      Authorization: "Bearer abc.def.ghi",
      cookie: "rt_session=abc",
      password: "hunter2",
      clientSecret: "s3cr3t",
      code: "483920",
      verificationCode: "123456",
      phone: "+50688887777",
      documentId: "1-2345-6789",
      guestName: "Ana Pérez",
      headers: { "x-actor-id": "actor_123", "x-request-id": "req_1" },
    },
    list: [{ email: "other@example.com" }],
    statusCode: 500,
    depositId: "dep_1",
    note: "Escribe a guest@example.com o usa Bearer abc.def",
    url: "https://example.com/reset?token=abc123&next=/",
    createdAt: new Date("2026-12-06T00:00:00.000Z"),
  };

  const scrubbed = scrubSensitive(input) as Record<string, unknown>;
  const nested = scrubbed.nested as Record<string, unknown>;
  const headers = nested.headers as Record<string, unknown>;
  const list = scrubbed.list as Array<Record<string, unknown>>;

  assert.equal(scrubbed.email, REDACTED_VALUE);
  assert.equal(nested.accessToken, REDACTED_VALUE);
  assert.equal(nested.Authorization, REDACTED_VALUE);
  assert.equal(nested.cookie, REDACTED_VALUE);
  assert.equal(nested.password, REDACTED_VALUE);
  assert.equal(nested.clientSecret, REDACTED_VALUE);
  assert.equal(nested.code, REDACTED_VALUE);
  assert.equal(nested.verificationCode, REDACTED_VALUE);
  assert.equal(nested.phone, REDACTED_VALUE);
  assert.equal(nested.documentId, REDACTED_VALUE);
  assert.equal(nested.guestName, REDACTED_VALUE);
  assert.equal(headers["x-actor-id"], REDACTED_VALUE);
  assert.equal(headers["x-request-id"], "req_1");
  assert.equal(list[0].email, REDACTED_VALUE);

  assert.equal(scrubbed.statusCode, 500);
  assert.equal(scrubbed.depositId, "dep_1");
  assert.equal(scrubbed.note, "Escribe a [REDACTED_EMAIL] o usa Bearer [REDACTED]");
  assert.equal(scrubbed.url, "https://example.com/reset?token=[REDACTED]&next=/");
  assert.equal(scrubbed.createdAt, "2026-12-06T00:00:00.000Z");

  assert.equal(input.email, "guest@example.com");
  assert.equal(input.nested.password, "hunter2");
});

test("scrubSensitive handles circular references and Error values", () => {
  const circular: Record<string, unknown> = { depositId: "dep_1" };
  circular.self = circular;

  const scrubbed = scrubSensitive(circular) as Record<string, unknown>;
  assert.equal(scrubbed.depositId, "dep_1");
  assert.equal(scrubbed.self, "[CIRCULAR]");

  const scrubbedError = scrubSensitive(new Error("falló para guest@example.com")) as Record<
    string,
    unknown
  >;
  assert.equal(scrubbedError.name, "Error");
  assert.equal(scrubbedError.message, "falló para [REDACTED_EMAIL]");
});

test("logStructured emits redacted context without mutating the caller object", () => {
  const originalWarn = console.warn;
  const lines: string[] = [];
  console.warn = (message?: unknown) => {
    lines.push(String(message));
  };

  try {
    const context = { email: "guest@example.com", token: "tok_live_123", depositId: "dep_1" };
    const entry = logStructured("warn", "otp_failed", context);
    assert.equal(lines.length, 1);

    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    assert.equal(parsed.email, REDACTED_VALUE);
    assert.equal(parsed.token, REDACTED_VALUE);
    assert.equal(parsed.depositId, "dep_1");
    assert.equal(entry.email, REDACTED_VALUE);
    assert.equal(context.email, "guest@example.com");
  } finally {
    console.warn = originalWarn;
  }
});

test("captureServerError redacts logs and the Sentry payload", async () => {
  const previousDsn = process.env.SENTRY_DSN;
  const originalError = console.error;
  const lines: string[] = [];
  console.error = (message?: unknown) => {
    lines.push(String(message));
  };

  try {
    process.env.SENTRY_DSN = "https://pubKey123@o456.ingest.sentry.io/789";
    const requests: Array<{ url: string; body: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      requests.push({ url: String(input), body: String(init?.body ?? "") });
      return new Response(null, { status: 200 });
    };

    const result = await captureServerError(
      new Error("falló para guest@example.com"),
      { email: "guest@example.com", nested: { password: "hunter2" }, depositId: "dep_1" },
      mockFetch,
    );

    assert.deepEqual(result, { logged: true, sentrySent: true });
    assert.equal(lines.length, 1);
    assert.ok(!lines[0].includes("guest@example.com"));
    const logged = JSON.parse(lines[0]) as Record<string, unknown>;
    assert.equal(logged.email, REDACTED_VALUE);
    assert.equal(logged.errorMessage, "falló para [REDACTED_EMAIL]");

    assert.equal(requests.length, 1);
    assert.ok(!requests[0].body.includes("guest@example.com"));
    assert.ok(!requests[0].body.includes("hunter2"));
    const sentryPayload = JSON.parse(requests[0].body) as Record<string, unknown>;
    assert.equal(sentryPayload.message, "falló para [REDACTED_EMAIL]");
    const extra = sentryPayload.extra as Record<string, unknown>;
    assert.equal(extra.email, REDACTED_VALUE);
    assert.equal(extra.depositId, "dep_1");
  } finally {
    console.error = originalError;
    if (previousDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = previousDsn;
  }
});
