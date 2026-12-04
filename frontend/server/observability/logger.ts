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

function getAppEnv(): string {
  return process.env.APP_ENV?.trim() || process.env.NODE_ENV || "development";
}

export function logStructured(
  level: LogLevel,
  event: string,
  context?: Record<string, unknown>,
): StructuredLogEntry {
  const entry: StructuredLogEntry = {
    timestamp: new Date().toISOString(),
    level,
    env: getAppEnv(),
    event,
    ...context,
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
  const errorMessage = error instanceof Error ? error.message : String(error);
  const errorStack = error instanceof Error ? error.stack : undefined;

  logStructured("error", "server_error", {
    errorMessage,
    ...(errorStack ? { errorStack } : {}),
    ...context,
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
        extra: context ?? {},
      }),
    });
    return { logged: true, sentrySent: response.ok };
  } catch {
    return { logged: true, sentrySent: false };
  }
}
