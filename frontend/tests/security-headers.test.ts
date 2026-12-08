import assert from "node:assert/strict";
import test from "node:test";
import {
  buildContentSecurityPolicy,
  buildCspHeader,
  buildSecurityHeaders,
  originOf,
  sentryReportUri,
} from "../lib/security-headers.ts";

const asMap = (headers: { key: string; value: string }[]) =>
  new Map(headers.map((h) => [h.key, h.value]));

test("production headers include every required header", () => {
  const h = asMap(buildSecurityHeaders({ isProduction: true }));
  assert.equal(h.get("X-Frame-Options"), "DENY");
  assert.equal(h.get("X-Content-Type-Options"), "nosniff");
  assert.equal(h.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.match(h.get("Permissions-Policy") ?? "", /camera=\(\)/);
  assert.match(h.get("Strict-Transport-Security") ?? "", /max-age=\d+/);
  assert.ok(!h.has("Content-Security-Policy"));
});

test("HSTS is only sent in production", () => {
  const h = asMap(buildSecurityHeaders({ isProduction: false }));
  assert.ok(!h.has("Strict-Transport-Security"));
  assert.equal(h.get("X-Frame-Options"), "DENY");
});

test("CSP allows unsafe-eval only outside production", () => {
  assert.match(buildContentSecurityPolicy({ isProduction: false }), /'unsafe-eval'/);
  assert.doesNotMatch(buildContentSecurityPolicy({ isProduction: true }), /'unsafe-eval'/);
});

test("CSP locks framing and allows the storage origin and QR images", () => {
  const csp = buildContentSecurityPolicy({
    isProduction: true,
    storageEndpoint: "https://acct.r2.cloudflarestorage.com",
  });
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /connect-src 'self' https:\/\/acct\.r2\.cloudflarestorage\.com/);
  assert.match(csp, /img-src [^;]*https:(;| |$)/);
});

test("originOf accepts only HTTP(S) origins and strips path and query", () => {
  assert.equal(
    originOf("https://acct.r2.cloudflarestorage.com/bucket/key?x=1"),
    "https://acct.r2.cloudflarestorage.com",
  );
  assert.equal(originOf("http://localhost:9000/evidence"), "http://localhost:9000");
  assert.equal(originOf(undefined), null);
  assert.equal(originOf(""), null);
  assert.equal(originOf("not a url"), null);
  assert.equal(originOf("data:text/plain;base64,AAAA"), null);
  assert.equal(originOf("ftp://files.example.com"), null);
});

test("CSP never emits the literal null origin", () => {
  const bad = buildContentSecurityPolicy({
    isProduction: true,
    storageEndpoint: "data:text/plain,hi",
  });
  assert.doesNotMatch(bad, /\bnull\b/);
  const none = buildContentSecurityPolicy({ isProduction: true });
  assert.match(none, /connect-src 'self'(;|$)/);
  const withPath = buildContentSecurityPolicy({
    isProduction: true,
    storageEndpoint: "https://s3.example.com/bucket?a=b",
  });
  assert.match(withPath, /connect-src 'self' https:\/\/s3\.example\.com(;|$)/);
});

test("CSP sets every key directive", () => {
  const csp = buildContentSecurityPolicy({ isProduction: true, nonce: "abc123" });
  assert.match(csp, /(^|; )default-src 'self'(;|$)/);
  assert.match(csp, /base-uri 'self'/);
  assert.match(csp, /form-action 'self'/);
  assert.match(csp, /frame-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
});

test("script-src uses the nonce and drops unsafe-inline", () => {
  const csp = buildContentSecurityPolicy({ isProduction: true, nonce: "abc123" });
  const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
  assert.equal(scriptSrc, "script-src 'self' 'nonce-abc123'");
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
});

test("img-src has no redundant entries covered by https:", () => {
  const csp = buildContentSecurityPolicy({
    isProduction: true,
    storageEndpoint: "https://acct.r2.cloudflarestorage.com",
  });
  const imgSrc = csp.split("; ").find((d) => d.startsWith("img-src")) ?? "";
  assert.equal(imgSrc, "img-src 'self' data: blob: https:");
  const dev = buildContentSecurityPolicy({
    isProduction: false,
    storageEndpoint: "http://localhost:9000",
  });
  assert.match(dev, /img-src [^;]*http:\/\/localhost:9000/);
});

test("report-uri is derived from the Sentry DSN and omitted otherwise", () => {
  const dsn = "https://publickey@o123.ingest.sentry.io/456";
  const uri = "https://o123.ingest.sentry.io/api/456/security/?sentry_key=publickey";
  assert.equal(sentryReportUri(dsn), uri);
  assert.ok(
    buildContentSecurityPolicy({ isProduction: true, sentryDsn: dsn }).includes(
      `report-uri ${uri}`,
    ),
  );
  assert.doesNotMatch(buildContentSecurityPolicy({ isProduction: true }), /report-uri/);
  assert.doesNotMatch(
    buildContentSecurityPolicy({ isProduction: true, sentryDsn: "garbage" }),
    /report-uri/,
  );
  assert.equal(sentryReportUri("https://o123.ingest.sentry.io/456"), null);
});

test("CSP header stays Report-Only and is separate from static headers", () => {
  assert.equal(
    buildCspHeader({ isProduction: true, nonce: "n" }).key,
    "Content-Security-Policy-Report-Only",
  );
  const keys = buildSecurityHeaders({ isProduction: true }).map((h) => h.key);
  assert.ok(!keys.includes("Content-Security-Policy-Report-Only"));
  assert.ok(!keys.includes("Content-Security-Policy"));
});

test("next config rules[0].headers carry the static security headers", async () => {
  const { default: config } = await import("../next.config.ts");
  const rules = await config.headers!();
  const h = asMap(rules[0].headers);
  assert.equal(h.get("X-Frame-Options"), "DENY");
  assert.equal(h.get("X-Content-Type-Options"), "nosniff");
  assert.equal(h.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(
    h.get("Permissions-Policy"),
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  );
});

test("next config disables X-Powered-By and applies headers to all routes", async () => {
  const { default: config } = await import("../next.config.ts");
  assert.equal(config.poweredByHeader, false);
  const rules = await config.headers!();
  assert.equal(rules[0].source, "/:path*");
});
