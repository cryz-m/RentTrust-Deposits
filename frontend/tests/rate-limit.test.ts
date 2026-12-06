import assert from "node:assert/strict";
import test from "node:test";
import {
  FixedWindowRateLimiter,
  OTP_REQUEST_POLICY,
  PUBLIC_DEPOSITS_POLICY,
  buildRateLimitKey,
  getClientIp,
  getRateLimitRule,
} from "../lib/rate-limit.ts";

test("getClientIp prefers the first x-forwarded-for hop", () => {
  const headers = new Headers({
    "x-forwarded-for": "203.0.113.5, 10.0.0.1, 10.0.0.2",
    "x-real-ip": "198.51.100.7",
  });
  assert.equal(getClientIp(headers), "203.0.113.5");
});

test("getClientIp falls back to x-real-ip and then unknown", () => {
  assert.equal(getClientIp(new Headers({ "x-real-ip": " 198.51.100.7 " })), "198.51.100.7");
  assert.equal(getClientIp(new Headers({ "x-forwarded-for": "   " })), "unknown");
  assert.equal(getClientIp(new Headers()), "unknown");
});

test("buildRateLimitKey scopes counters by bucket and normalized IP", () => {
  assert.equal(buildRateLimitKey(" 203.0.113.5 ", "api:evidence"), "api:evidence:203.0.113.5");
  assert.equal(buildRateLimitKey("", "page:login"), "page:login:unknown");
  assert.notEqual(
    buildRateLimitKey("203.0.113.5", "api:evidence"),
    buildRateLimitKey("203.0.113.5", "api:public:deposits"),
  );
});

test("fixed window admits exactly the limit and blocks the next request", () => {
  const limiter = new FixedWindowRateLimiter();
  const policy = { limit: 3, windowMs: 1_000 };

  const first = limiter.check("client", policy, 0);
  assert.equal(first.allowed, true);
  assert.equal(first.remaining, 2);
  assert.equal(first.resetAt, 1_000);

  assert.equal(limiter.check("client", policy, 10).remaining, 1);
  assert.equal(limiter.check("client", policy, 20).remaining, 0);

  const blocked = limiter.check("client", policy, 30);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 1);
});

test("fixed window resets after the window elapses and isolates keys", () => {
  const limiter = new FixedWindowRateLimiter();
  const policy = { limit: 1, windowMs: 1_000 };

  assert.equal(limiter.check("a", policy, 0).allowed, true);
  assert.equal(limiter.check("a", policy, 500).allowed, false);
  assert.equal(limiter.check("b", policy, 500).allowed, true);
  assert.equal(limiter.check("a", policy, 1_000).allowed, true);
});

test("fixed window bounds memory by evicting the oldest window", () => {
  const limiter = new FixedWindowRateLimiter({ maxEntries: 2 });
  const policy = { limit: 5, windowMs: 1_000 };

  limiter.check("a", policy, 0);
  limiter.check("b", policy, 0);
  assert.equal(limiter.size, 2);

  limiter.check("c", policy, 0);
  assert.equal(limiter.size, 2);
});

test("getRateLimitRule maps sensitive routes and leaves everything else alone", () => {
  const otpRequest = getRateLimitRule("/api/auth/otp/request");
  const otpVerify = getRateLimitRule("/api/auth/otp/verify");
  const publicDeposit = getRateLimitRule("/api/public/deposits/slug-123");
  const evidence = getRateLimitRule("/api/evidence/upload-url");
  const login = getRateLimitRule("/login/");

  assert.ok(otpRequest);
  assert.ok(otpVerify);
  assert.ok(publicDeposit);
  assert.ok(evidence);
  assert.ok(login);

  assert.equal(otpRequest.kind, "api");
  assert.equal(publicDeposit.kind, "api");
  assert.equal(login.kind, "page");
  assert.equal(otpRequest.bucket, "api:auth:otp:request");
  assert.equal(otpVerify.bucket, "api:auth:otp:verify");
  assert.equal(publicDeposit.bucket, "api:public:deposits");
  assert.equal(evidence.bucket, "api:evidence");
  assert.equal(login.bucket, "page:login");

  assert.ok(otpRequest.policy.limit < OTP_REQUEST_POLICY.limit + 1);
  assert.ok(otpRequest.policy.limit < publicDeposit.policy.limit);
  assert.ok(otpVerify.policy.limit < evidence.policy.limit);
  assert.ok(PUBLIC_DEPOSITS_POLICY.limit > OTP_REQUEST_POLICY.limit);

  assert.equal(getRateLimitRule("/api/public/deposits"), getRateLimitRule("/api/public/deposits/"));
  assert.equal(getRateLimitRule("/api/evidence"), getRateLimitRule("/api/evidence/"));

  assert.equal(getRateLimitRule("/dashboard"), null);
  assert.equal(getRateLimitRule("/admin/users"), null);
  assert.equal(getRateLimitRule("/api/health"), null);
  assert.equal(getRateLimitRule("/api/deposits/123"), null);
  assert.equal(getRateLimitRule("/api/auth/me"), null);
});

test("fixed window rejects invalid configuration", () => {
  assert.throws(() => new FixedWindowRateLimiter({ maxEntries: 0 }), RangeError);
  const limiter = new FixedWindowRateLimiter();
  assert.throws(() => limiter.check("", { limit: 1, windowMs: 1 }, 0), TypeError);
  assert.throws(() => limiter.check("k", { limit: 0, windowMs: 1 }, 0), RangeError);
  assert.throws(() => limiter.check("k", { limit: 1, windowMs: 0 }, 0), RangeError);
});
