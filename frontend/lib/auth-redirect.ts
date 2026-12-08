const DEFAULT_NEXT_PATH = "/dashboard";
const INTERNAL_ORIGIN = "https://renttrust.internal";

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Normalizes and validates post-login `next` paths so redirects always remain
 * on the application origin and never accept backslashes, protocol-relative URLs,
 * or ASCII control characters.
 */
export function sanitizeNextPath(p?: string | null): string {
  if (
    typeof p !== "string" ||
    !p.startsWith("/") ||
    p.startsWith("//") ||
    p.includes("\\") ||
    hasAsciiControlChar(p)
  ) {
    return DEFAULT_NEXT_PATH;
  }
  try {
    const url = new URL(p, INTERNAL_ORIGIN);
    if (
      url.origin !== INTERNAL_ORIGIN ||
      !url.pathname.startsWith("/") ||
      url.pathname.startsWith("//") ||
      url.pathname.includes("\\")
    ) {
      return DEFAULT_NEXT_PATH;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_NEXT_PATH;
  }
}
