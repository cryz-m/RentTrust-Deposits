import type { DepositStatus } from "../../lib/deposit-state-machine.ts";
import { sendTransactionalNotification } from "../notifications/service.ts";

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
}

/** Once checkout has passed, remind the host (once per deposit) to release or file a claim before the deadline. */
export async function sendCheckoutReviewReminders({ now = new Date(), limit = 50 }: { now?: Date; limit?: number } = {}, deps?: CheckoutReminderDeps) {
  const db = deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<CheckoutReminderDeps["db"]>);
  const notify = deps?.notify ?? sendTransactionalNotification;
  const due = await db.depositRequest.findMany({
    where: { status: { in: REVIEWABLE }, checkoutAt: { lte: now }, reviewDeadlineAt: { gt: now }, auditEvents: { none: { eventType: REMINDER_EVENT } } },
    include: { host: true, property: true },
    take: limit,
  });
  for (const deposit of due) {
    await db.auditEvent.create({ data: { depositRequestId: deposit.id, eventType: REMINDER_EVENT, metadata: { sentAt: now.toISOString() } } });
    void notify({ to: deposit.host.email, template: "CHECKOUT_REVIEW_REMINDER", depositRequestId: deposit.id, data: { depositSlug: deposit.publicSlug, propertyName: deposit.property?.name } }).catch(() => {});
  }
  return { remindedIds: due.map((d) => d.id) };
}
