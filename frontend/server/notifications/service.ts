import { isProductionOrMainnet } from "../compliance/screening.ts";
import { renderNotificationEmail, type NotificationLocale, type NotificationTemplate } from "./templates.ts";

export interface SendNotificationInput {
  to: string;
  template: NotificationTemplate;
  depositRequestId?: string;
  locale?: NotificationLocale;
  data?: Record<string, string | number | undefined>;
}

/** Maps a stored user language preference ("en", "en-US", ...) to a supported notification locale. */
export function resolveNotificationLocale(preference?: string | null): NotificationLocale | undefined {
  const base = preference?.trim().toLowerCase().split(/[-_]/)[0];
  return base === "en" || base === "es" ? base : undefined;
}

export const DEFAULT_NOTIFICATION_FETCH_TIMEOUT_MS = 10_000;

export interface NotificationDeps {
  db?: { auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> } };
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
}

export const EMAIL_PROVIDER_NOT_CONFIGURED = "EMAIL_PROVIDER_NOT_CONFIGURED";

export class NotificationConfigurationError extends Error {
  readonly code = EMAIL_PROVIDER_NOT_CONFIGURED;
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = "NotificationConfigurationError";
  }
}

export interface SendNotificationResult {
  ok: boolean;
  /** SIMULATED: nothing left the server (dev/staging without a provider). */
  status: "SENT" | "FAILED" | "SIMULATED";
  mode: "resend" | "simulated";
  providerMessageId: string | null;
  error?: string;
}

export function isResendConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const key = env.EMAIL_PROVIDER_API_KEY?.trim();
  if (!key) return false;
  const lower = key.toLowerCase();
  return (
    !lower.includes("replace-with-") &&
    !lower.includes("replace_with_") &&
    !lower.includes("placeholder")
  );
}

async function recordAudit(
  deps: NotificationDeps | undefined,
  depositRequestId: string | undefined,
  eventType: "NOTIFICATION_SENT" | "NOTIFICATION_FAILED" | "NOTIFICATION_SIMULATED",
  metadata: Record<string, unknown>,
) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<NotificationDeps["db"]>);
  await db.auditEvent.create({
    data: { depositRequestId: depositRequestId ?? null, eventType, metadata },
  });
}

export async function sendTransactionalNotification(
  { to, template, depositRequestId, locale = "es", data }: SendNotificationInput,
  deps?: NotificationDeps,
): Promise<SendNotificationResult> {
  const env = deps?.env ?? process.env;
  const configured = isResendConfigured(env);
  if (!configured && isProductionOrMainnet(env)) {
    throw new NotificationConfigurationError("EMAIL_PROVIDER_API_KEY is not configured; simulated email is not allowed in production.");
  }
  const rendered = renderNotificationEmail({ template, locale, data });
  let providerMessageId: string | null = null;
  let mode: "resend" | "simulated" = "simulated";
  let error: string | undefined;

  if (configured) {
    mode = "resend";
    const timeoutMs =
      deps?.timeoutMs !== undefined && deps.timeoutMs > 0
        ? deps.timeoutMs
        : DEFAULT_NOTIFICATION_FETCH_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const fetchImpl = deps?.fetch ?? fetch;
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.EMAIL_PROVIDER_API_KEY!.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM?.trim() || "RentTrust Deposits <no-reply@renttrust.app>",
          to: [to],
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        error = `Resend API error (${res.status})`;
      } else {
        const body = (await res.json().catch(() => ({}))) as { id?: string };
        providerMessageId = body.id ?? null;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "Failed to send email";
    } finally {
      clearTimeout(timer);
    }
  } else {
    console.info(JSON.stringify({ event: "NOTIFICATION_SIMULATED", channel: "EMAIL", to, template, subject: rendered.subject }));
  }

  // Never report SENT for an email that did not leave the server.
  const status = error ? "FAILED" : mode === "simulated" ? "SIMULATED" : "SENT";
  const eventType = error ? "NOTIFICATION_FAILED" : mode === "simulated" ? "NOTIFICATION_SIMULATED" : "NOTIFICATION_SENT";
  await recordAudit(deps, depositRequestId, eventType, {
    recipient: to,
    template,
    channel: "EMAIL",
    providerMessageId,
    mode,
    ...(error ? { error } : {}),
  });

  return { ok: !error, status, mode, providerMessageId, ...(error ? { error } : {}) };
}
