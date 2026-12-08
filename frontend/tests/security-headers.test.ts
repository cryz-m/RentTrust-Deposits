import assert from "node:assert/strict";
import test from "node:test";
import { buildContentSecurityPolicy, buildSecurityHeaders } from "../lib/security-headers.ts";

const asMap = (headers: { key: string; value: string }[]) => new Map(headers.map((h) => [h.key, h.value]));

test("production headers include every required header", () => {
  const h = asMap(buildSecurityHeaders({ isProduction: true }));
  assert.equal(h.get("X-Frame-Options"), "DENY");
  assert.equal(h.get("X-Content-Type-Options"), "nosniff");
  assert.equal(h.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.match(h.get("Permissions-Policy") ?? "", /camera=\(\)/);
  assert.match(h.get("Strict-Transport-Security") ?? "", /max-age=\d+/);
  assert.ok(h.has("Content-Security-Policy-Report-Only"));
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
  const csp = buildContentSecurityPolicy({ isProduction: true, storageEndpoint: "https://acct.r2.cloudflarestorage.com" });
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /connect-src 'self' https:\/\/acct\.r2\.cloudflarestorage\.com/);
  assert.match(csp, /img-src [^;]*https:\/\/api\.qrserver\.com/);
});

test("next config disables X-Powered-By and applies headers to all routes", async () => {
  const { default: config } = await import("../next.config.ts");
  assert.equal(config.poweredByHeader, false);
  const rules = await config.headers!();
  assert.equal(rules[0].source, "/:path*");
});
