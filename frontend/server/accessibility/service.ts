import {
  ACCESSIBILITY_RESPONSE_BUSINESS_DAYS,
  addBusinessDays,
  parseAccessibilityRequest,
  type AccessibilityRequestInput,
} from "../../lib/accessibility.ts";

export interface AccessibilityRequestRecord {
  id: string;
  respondBy: Date | string;
}

export interface AccessibilityRequestDeps {
  now?: () => Date;
  /** Support mailbox that receives the notification; email is skipped when unset. */
  contactEmail?: string | null;
  db?: {
    accessibilityRequest: {
      create(args: { data: Record<string, unknown> }): Promise<AccessibilityRequestRecord>;
    };
  };
  notify?: (notification: {
    to: string;
    template: "ACCESSIBILITY_REQUEST_RECEIVED";
    data: Record<string, string>;
  }) => Promise<unknown>;
}

export class AccessibilityRequestError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "AccessibilityRequestError";
    this.status = status;
  }
}

export function getAccessibilityRequestErrorStatus(error: unknown): {
  status: number;
  message: string;
} {
  if (error instanceof AccessibilityRequestError) {
    return { status: error.status, message: error.message };
  }
  return { status: 500, message: "Internal server error." };
}

export async function createAccessibilityRequest(
  body: unknown,
  deps?: AccessibilityRequestDeps,
): Promise<{ id: string; respondBy: string }> {
  let input: AccessibilityRequestInput;
  try {
    input = parseAccessibilityRequest(body);
  } catch (error) {
    throw new AccessibilityRequestError(
      error instanceof Error ? error.message : "Invalid request payload.",
      400,
    );
  }
  const now = deps?.now?.() ?? new Date();
  const respondBy = addBusinessDays(now, ACCESSIBILITY_RESPONSE_BUSINESS_DAYS);
  const db =
    deps?.db ??
    ((await import("@/server/db")).prisma as unknown as NonNullable<
      AccessibilityRequestDeps["db"]
    >);
  const created = await db.accessibilityRequest.create({ data: { ...input, respondBy } });

  const contactEmail =
    deps?.contactEmail !== undefined
      ? deps.contactEmail
      : process.env.ACCESSIBILITY_CONTACT_EMAIL?.trim();
  if (contactEmail) {
    const notification = {
      to: contactEmail,
      template: "ACCESSIBILITY_REQUEST_RECEIVED" as const,
      data: {
        guestName: input.name,
        contactEmail: input.email,
        message: input.message,
        respondBy: respondBy.toISOString().slice(0, 10),
      },
    };
    try {
      if (deps?.notify) await deps.notify(notification);
      else {
        const { sendTransactionalNotification } = await import("@/server/notifications/service");
        await sendTransactionalNotification(notification);
      }
    } catch {
      /* the request is already stored; delivery failures are audited by the notification service */
    }
  }
  return { id: created.id, respondBy: new Date(created.respondBy).toISOString() };
}
