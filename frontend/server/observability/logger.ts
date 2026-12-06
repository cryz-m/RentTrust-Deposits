export type LogLevel = "info" | "warn" | "error";

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  env: string;
  event: string;
  [key: string]: unknown;
}

export interface ParsedSentryDsn {
  endpoint: string;
  authHeader: string;
  projectId: string;
}

export const REDACTED_VALUE = "[REDACTED]";
const MAX_SCRUB_DEPTH = 8;

const SENSITIVE_KEY_PATTERNS = [
  /password/,
  /passwd/,
  /secret/,
  /token/,
  /cookie/,
  /authorization/,
  /credential/,
  /email/,
  /phone/,
  /documentid/,
  /documentnumber/,
  /nationalid/,
  /identification/,
  /birthdate/,
  /apikey/,
  /privatekey/,
  /sessionid/,
  /csrf/,
  /address/,
  /verificationcode/,
  /accesscode/,
  /reservationcode/,
  /securitycode/,
];

const SENSITIVE_NAME_KEYS = new Set([
  "guestname",
  "fullname",
  "firstname",
  "lastname",
  "legalname",
]);
const SENSITIVE_EXACT_KEYS = new Set([
  "code",
  "ip",
  "clientip",
  "remoteip",
  "xforwardedfor",
  "xrealip",
]);

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const STELLAR_SECRET_PATTERN = /\bS[A-Z2-7]{55}\b/g;
const SENSITIVE_QUERY_PATTERN =
  /([?&](?:token|access_token|refresh_token|code|otp|secret|password|email|phone|key)=)[^&\s#]+/gi;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (!normalized) return false;
  if (normalized.startsWith("xactor")) return true;
  if (SENSITIVE_EXACT_KEYS.has(normalized) || SENSITIVE_NAME_KEYS.has(normalized)) return true;
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(normalized));
}

function scrubString(value: string): string {
  return value
    .replace(BEARER_PATTERN, `Bearer ${REDACTED_VALUE}`)
    .replace(JWT_PATTERN, REDACTED_VALUE)
    .replace(STELLAR_SECRET_PATTERN, REDACTED_VALUE)
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(SENSITIVE_QUERY_PATTERN, `$1${REDACTED_VALUE}`);
}

function scrubValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === "string") return scrubString(value);
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof URL) return scrubString(value.toString());
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubString(value.message),
      ...(value.stack ? { stack: scrubString(value.stack) } : {}),
    };
  }
  if (depth >= MAX_SCRUB_DEPTH) return "[MAX_DEPTH]";
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);

  if (Array.isArray(value)) return value.map((item) => scrubValue(item, seen, depth + 1));

  const scrubbed: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    scrubbed[key] = isSensitiveKey(key) ? REDACTED_VALUE : scrubValue(item, seen, depth + 1);
  }
  return scrubbed;
}

/**
 * Recursively removes personal data and credentials from a log/Sentry payload.
 * Sensitive keys are replaced wholesale; free-text values also have emails,
 * bearer tokens, JWTs, Stellar secret seeds, and sensitive query parameters
 * redacted. The input object is never mutated.
 */
export function scrubSensitive(value: unknown): unknown {
  return scrubValue(value, new WeakSet<object>(), 0);
}

function getAppEnv(): string {
  return process.env.APP_ENV?.trim() || process.env.NODE_ENV || "development";
}

export function logStructured(
  level: LogLevel,
  event: string,
  context?: Record<string, unknown>,
): StructuredLogEntry {
  const safeContext = scrubSensitive(context ?? {}) as Record<string, unknown>;
  const entry: StructuredLogEntry = {
    timestamp: new Date().toISOString(),
    level,
    env: getAppEnv(),
    event: scrubSensitive(event) as string,
    ...safeContext,
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
  return entry;
}

export function parseSentryDsn(dsn?: string): ParsedSentryDsn | null {
  const raw = dsn?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.username) return null;
    const segments = url.pathname.split("/").filter(Boolean);
    const projectId = segments.pop();
    if (!projectId) return null;
    const basePath = segments.length > 0 ? `/${segments.join("/")}` : "";
    const endpoint = `${url.protocol}//${url.host}${basePath}/api/${projectId}/store/`;
    const secretPart = url.password ? `, sentry_secret=${url.password}` : "";
    const authHeader = `Sentry sentry_version=7, sentry_client=renttrust-logger/1.0, sentry_key=${url.username}${secretPart}`;
    return { endpoint, authHeader, projectId };
  } catch {
    return null;
  }
}

export async function captureServerError(
  error: unknown,
  context?: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<{ logged: true; sentrySent: boolean }> {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const rawStack = error instanceof Error ? error.stack : undefined;
  const errorMessage = scrubSensitive(rawMessage) as string;
  const errorStack = rawStack ? (scrubSensitive(rawStack) as string) : undefined;
  const safeContext = scrubSensitive(context ?? {}) as Record<string, unknown>;

  logStructured("error", "server_error", {
    errorMessage,
    ...(errorStack ? { errorStack } : {}),
    ...safeContext,
  });

  const parsed = parseSentryDsn(process.env.SENTRY_DSN);
  if (!parsed) return { logged: true, sentrySent: false };

  try {
    const response = await fetchFn(parsed.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sentry-Auth": parsed.authHeader },
      body: JSON.stringify({
        event_id: crypto.randomUUID().replace(/-/g, ""),
        timestamp: Math.floor(Date.now() / 1000),
        level: "error",
        platform: "node",
        environment: getAppEnv(),
        message: errorMessage,
        extra: safeContext,
      }),
    });
    return { logged: true, sentrySent: response.ok };
  } catch {
    return { logged: true, sentrySent: false };
  }
}
