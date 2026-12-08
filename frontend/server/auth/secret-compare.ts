import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time comparison of a presented secret against the expected one.
 * Both sides are hashed first so the comparison length never leaks.
 * Empty or missing values never match.
 */
export function safeEqualSecret(presented: string | null | undefined, expected: string | null | undefined): boolean {
  if (!presented || !expected) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(presented), digest(expected));
}
