/**
 * Edge-compatible, dependency-free rate limiting.
 *
 * The default {@link rateLimiter} keeps its windows in a module-level `Map`.
 * That means every runtime instance (serverless invocation/isolate, container,
 * or edge node) has an independent counter: limits are best-effort and are not
 * shared across instances or regions. Production deployments with more than one
 * instance MUST replace the store with a shared backend such as Redis, Upstash,
 * or a database-backed counter. Keep the pure key/policy helpers below when
 * swapping the store so the middleware contract stays the same.
 *
 * In-memory entries hold only the client IP (as part of the key) for the life
 * of the window; they are pruned when they expire or when the store reaches
 * {@link DEFAULT_MAX_ENTRIES}.
 */

export type RateLimitKind = "api" | "page";

export interface RateLimitPolicy {
  /** Maximum number of requests allowed per key within the window. */
  readonly limit: number;
  /** Window length in milliseconds. */
  readonly windowMs: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  /** Epoch milliseconds at which the current window resets. */
  readonly resetAt: number;
  /** Whole seconds to advertise in `Retry-After` (always at least 1). */
  readonly retryAfterSeconds: number;
}

export interface RateLimitRule {
  /** Stable bucket name. Combined with the client IP to build the store key. */
  readonly bucket: string;
  readonly policy: RateLimitPolicy;
  readonly kind: RateLimitKind;
}

export interface HeaderReader {
  get(name: string): string | null;
}

const MINUTE_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 10_000;

/** Sending a one-time code costs money and can be abused to spam a mailbox. */
export const OTP_REQUEST_POLICY: RateLimitPolicy = { limit: 5, windowMs: 10 * MINUTE_MS };
/** Verification is stricter than a normal page but loose enough for typos. */
export const OTP_VERIFY_POLICY: RateLimitPolicy = { limit: 10, windowMs: 10 * MINUTE_MS };
/** Public deposit links are read-heavy and can be shared widely. */
export const PUBLIC_DEPOSITS_POLICY: RateLimitPolicy = { limit: 60, windowMs: MINUTE_MS };
/** Public accommodation requests are unauthenticated writes that can email support. */
export const ACCESSIBILITY_REQUEST_POLICY: RateLimitPolicy = { limit: 5, windowMs: 10 * MINUTE_MS };
/** Evidence uploads are authenticated, expensive, and write data. */
export const EVIDENCE_POLICY: RateLimitPolicy = { limit: 30, windowMs: MINUTE_MS };
/** Login page requests do not touch the database, but still deserve a cap. */
export const LOGIN_POLICY: RateLimitPolicy = { limit: 30, windowMs: MINUTE_MS };

const OTP_REQUEST_RULE: RateLimitRule = {
  bucket: "api:auth:otp:request",
  policy: OTP_REQUEST_POLICY,
  kind: "api",
};

const OTP_VERIFY_RULE: RateLimitRule = {
  bucket: "api:auth:otp:verify",
  policy: OTP_VERIFY_POLICY,
  kind: "api",
};

const PUBLIC_DEPOSITS_RULE: RateLimitRule = {
  bucket: "api:public:deposits",
  policy: PUBLIC_DEPOSITS_POLICY,
  kind: "api",
};

const ACCESSIBILITY_REQUEST_RULE: RateLimitRule = {
  bucket: "api:public:accessibility-requests",
  policy: ACCESSIBILITY_REQUEST_POLICY,
  kind: "api",
};

const EVIDENCE_RULE: RateLimitRule = {
  bucket: "api:evidence",
  policy: EVIDENCE_POLICY,
  kind: "api",
};

const LOGIN_RULE: RateLimitRule = {
  bucket: "page:login",
  policy: LOGIN_POLICY,
  kind: "page",
};

interface WindowEntry {
  count: number;
  resetAt: number;
}

export interface FixedWindowRateLimiterOptions {
  /** Hard cap on tracked keys. Oldest windows are evicted when the cap is hit. */
  maxEntries?: number;
}

/**
 * Extracts a stable client identifier from proxy headers.
 *
 * `x-forwarded-for` may contain a comma-separated chain; the first value is the
 * original client. The deployment proxy must overwrite (not append to) these
 * headers, otherwise clients can spoof their identity.
 */
export function getClientIp(headers: HeaderReader): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
  return "unknown";
}

/** Builds a per-bucket, per-IP key so one noisy route cannot exhaust another. */
export function buildRateLimitKey(ip: string, bucket: string): string {
  const normalizedIp = ip.trim().toLowerCase() || "unknown";
  return `${bucket}:${normalizedIp}`;
}

/**
 * Maps a request pathname to its rate-limit rule, or `null` when the path is
 * not limited. Paths are exact except for the public-deposit and evidence
 * prefixes, which include every method and child route.
 */
export function getRateLimitRule(pathname: string): RateLimitRule | null {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (path === "/api/auth/otp/request") return OTP_REQUEST_RULE;
  if (path === "/api/auth/otp/verify") return OTP_VERIFY_RULE;
  if (path === "/api/public/deposits" || path.startsWith("/api/public/deposits/")) {
    return PUBLIC_DEPOSITS_RULE;
  }
  if (path === "/api/public/accessibility-requests") return ACCESSIBILITY_REQUEST_RULE;
  if (path === "/api/evidence" || path.startsWith("/api/evidence/")) return EVIDENCE_RULE;
  if (path === "/login") return LOGIN_RULE;
  return null;
}

function buildResult(
  allowed: boolean,
  limit: number,
  remaining: number,
  resetAt: number,
  now: number,
): RateLimitResult {
  return {
    allowed,
    limit,
    remaining: Math.max(0, remaining),
    resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

/**
 * Fixed-window limiter with an injectable clock. A window opens on the first
 * request for a key and admits exactly `policy.limit` requests; the next one in
 * that window is rejected.
 */
export class FixedWindowRateLimiter {
  private readonly store = new Map<string, WindowEntry>();
  private readonly maxEntries: number;

  constructor(options: FixedWindowRateLimiterOptions = {}) {
    const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError("maxEntries must be a positive safe integer");
    }
    this.maxEntries = maxEntries;
  }

  get size(): number {
    return this.store.size;
  }

  check(key: string, policy: RateLimitPolicy, now: number = Date.now()): RateLimitResult {
    if (!key) throw new TypeError("key must be a non-empty string");
    if (!Number.isFinite(now)) throw new TypeError("now must be a finite number");
    if (!Number.isSafeInteger(policy.limit) || policy.limit < 1) {
      throw new RangeError("policy.limit must be a positive safe integer");
    }
    if (!Number.isFinite(policy.windowMs) || policy.windowMs < 1) {
      throw new RangeError("policy.windowMs must be a positive number");
    }

    const existing = this.store.get(key);
    if (!existing || existing.resetAt <= now) {
      this.ensureCapacity(now);
      const resetAt = now + policy.windowMs;
      this.store.set(key, { count: 1, resetAt });
      return buildResult(true, policy.limit, policy.limit - 1, resetAt, now);
    }

    const count = existing.count + 1;
    existing.count = count;
    if (count > policy.limit) {
      return buildResult(false, policy.limit, 0, existing.resetAt, now);
    }
    return buildResult(true, policy.limit, policy.limit - count, existing.resetAt, now);
  }

  /** Clears all windows. Useful for tests and for a controlled restart. */
  reset(): void {
    this.store.clear();
  }

  private ensureCapacity(now: number): void {
    if (this.store.size < this.maxEntries) return;
    this.pruneExpired(now);
    while (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next();
      if (oldest.done) break;
      this.store.delete(oldest.value);
    }
  }

  private pruneExpired(now: number): void {
    for (const [key, entry] of this.store) {
      if (entry.resetAt <= now) this.store.delete(key);
    }
  }
}

/** Process/isolate-local limiter used by the middleware. See the file header. */
export const rateLimiter = new FixedWindowRateLimiter();
