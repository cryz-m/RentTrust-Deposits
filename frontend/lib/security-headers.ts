export type SecurityHeader = { key: string; value: string };

type Options = {
  isProduction: boolean;
  /** Presigned-upload storage endpoint (STORAGE_ENDPOINT); browsers PUT/GET evidence there. */
  storageEndpoint?: string;
};

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Browser-reachable origins (server-only calls to Privy, Horizon, Trustless Work,
 * Resend, Sentry and Google token endpoints never leave the server, so they are not listed):
 * - storage origin: presigned evidence upload (PUT) and read (GET)
 * - api.qrserver.com: QR image on the deposit link generator
 * - https: images: host-provided property photo URLs are arbitrary
 */
export function buildContentSecurityPolicy({ isProduction, storageEndpoint }: Options): string {
  const storage = originOf(storageEndpoint);
  const storageSources = storage ? [storage] : [];
  const directives = [
    "default-src 'self'",
    // Next.js inline bootstrap scripts need 'unsafe-inline' without nonces; dev needs eval for HMR.
    `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://api.qrserver.com https: ${storageSources.join(" ")}`.trim(),
    "font-src 'self' data:",
    `connect-src 'self' ${storageSources.join(" ")}`.trim(),
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ];
  return directives.join("; ");
}

export function buildSecurityHeaders(options: Options): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    // Report-Only: browser-side compatibility (uploads, photos) cannot be verified in CI. Flip once confirmed.
    { key: "Content-Security-Policy-Report-Only", value: buildContentSecurityPolicy(options) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  ];
  if (options.isProduction) {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
  }
  return headers;
}
