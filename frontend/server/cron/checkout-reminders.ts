import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import { isProductionEnvironment } from "../compliance/screening.ts";
import type { SendNotificationResult } from "../notifications/service.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";
import { logStructured } from "../observability/logger.ts";

const REMINDER_EVENT = "CHECKOUT_REVIEW_REMINDER_SENT";
const REVIEWABLE: DepositStatus[] = ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW"];

type ReminderRow = { id: string; publicSlug: string; host: { email: string }; property: { name: string } | null };

export interface CheckoutReminderDeps {
  db?: {
    depositRequest: {
      findMany(args: {
        where: { status: { in: DepositStatus[] }; checkoutAt: { lte: Date }; reviewDeadlineAt: { gt: Date }; auditEvents: { none: { eventType: string } } };
        include: { host: true; property: true };
        take: number;
      }): Promise<ReminderRow[]>;
    };
    auditEvent: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
  };
  notify?: typeof sendTransactionalNotification;
  env?: Record<string, string | undefined>;
}

/** Once checkout has passed, remind the host (once per deposit) to release or file a claim before the deadline. */
export async function sendCheckoutReviewReminders({ now = new Date(), limit = 50 }: { now?: Date; limit?: number } = {}, deps?: CheckoutReminderDeps) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<CheckoutReminderDeps["db"]>);
  const notify = deps?.notify ?? sendTransactionalNotification;
  const env = deps?.env ?? process.env;
  const due = await db.depositRequest.findMany({
    where: { status: { in: REVIEWABLE }, checkoutAt: { lte: now }, reviewDeadlineAt: { gt: now }, auditEvents: { none: { eventType: REMINDER_EVENT } } },
    include: { host: true, property: true },
    take: limit,
  });
  const remindedIds: string[] = [];
  for (const deposit of due) {
    let result: SendNotificationResult;
    try {
      result = await notify({ to: deposit.host.email, template: "CHECKOUT_REVIEW_REMINDER", depositRequestId: deposit.id, data: { depositSlug: deposit.publicSlug, propertyName: deposit.property?.name } });
    } catch (error) {
      // No audit: the `auditEvents: none` filter must keep this deposit eligible
      // so the next cron run retries the reminder.
      logStructured("warn", "cron_checkout_reminder_failed", {
        depositId: deposit.id,
        reason: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const delivered =
      result.status === "SENT" || (result.status === "SIMULATED" && !isProductionEnvironment(env));
    if (!delivered) {
      logStructured("warn", "cron_checkout_reminder_failed", {
        depositId: deposit.id,
        reason: result.status,
        ...(result.error ? { error: result.error } : {}),
      });
      continue;
    }
    await db.auditEvent.create({
      data: {
        depositRequestId: deposit.id,
        eventType: REMINDER_EVENT,
        metadata: {
          sentAt: now.toISOString(),
          status: result.status,
          mode: result.mode,
          providerMessageId: result.providerMessageId,
        },
      },
    });
    remindedIds.push(deposit.id);
  }
  return { remindedIds };
}
