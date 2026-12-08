export type SecurityHeader = { key: string; value: string };

type Options = {
  isProduction: boolean;
  /** Presigned-upload storage endpoint (STORAGE_ENDPOINT); browsers PUT/GET evidence there. */
  storageEndpoint?: string;
};

type CspOptions = Options & {
  /** Per-request nonce; Next.js reads it from the CSP request header and tags its inline scripts. */
  nonce?: string;
  /** SENTRY_DSN; when valid, CSP violations are reported to Sentry's security endpoint. */
  sentryDsn?: string;
};

export function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    // Non-HTTP(S) schemes (e.g. data:) yield the literal origin "null", which must never reach the policy.
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Sentry security-report endpoint derived from the DSN (the public key is safe to expose). */
export function sentryReportUri(dsn: string | undefined): string | null {
  const raw = dsn?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.username) return null;
    const segments = url.pathname.split("/").filter(Boolean);
    const projectId = segments.pop();
    if (!projectId) return null;
    const basePath = segments.length > 0 ? `/${segments.join("/")}` : "";
    return `${url.protocol}//${url.host}${basePath}/api/${projectId}/security/?sentry_key=${url.username}`;
  } catch {
    return null;
  }
}

/**
 * Browser-reachable origins (server-only calls to Privy, Horizon, Trustless Work,
 * Resend, Sentry and Google token endpoints never leave the server, so they are not listed):
 * - storage origin: presigned evidence upload (PUT) and read (GET)
 * - https: images: host-provided property photo URLs are arbitrary; this already covers
 *   api.qrserver.com and any HTTPS storage origin, so they are not listed separately
 */
export function buildContentSecurityPolicy({
  isProduction,
  storageEndpoint,
  nonce,
  sentryDsn,
}: CspOptions): string {
  const storage = originOf(storageEndpoint);
  const storageSources = storage ? [storage] : [];
  // Plain-HTTP storage (local dev) is not subsumed by `https:`.
  const insecureStorageImg = storage && storage.startsWith("http:") ? [storage] : [];
  const reportUri = sentryReportUri(sentryDsn);
  const directives = [
    "default-src 'self'",
    // Inline bootstrap scripts are authorized by the per-request nonce; dev needs eval for HMR.
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ""}${isProduction ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    ["img-src 'self' data: blob: https:", ...insecureStorageImg].join(" "),
    "font-src 'self' data:",
    ["connect-src 'self'", ...storageSources].join(" "),
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  if (reportUri) directives.push(`report-uri ${reportUri}`);
  return directives.join("; ");
}

/**
 * CSP header, generated per request in middleware (nonce + runtime env).
 * Report-Only: browser-side compatibility (uploads, photos) cannot be verified in CI. Flip once confirmed.
 */
export function buildCspHeader(options: CspOptions): SecurityHeader {
  return { key: "Content-Security-Policy-Report-Only", value: buildContentSecurityPolicy(options) };
}

/** Static security headers (build-time safe). The CSP is not here: it needs a per-request nonce. */
export function buildSecurityHeaders(options: Pick<Options, "isProduction">): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
  ];
  if (options.isProduction) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    });
  }
  return headers;
}
