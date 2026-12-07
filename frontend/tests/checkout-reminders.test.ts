import assert from "node:assert/strict";
import test from "node:test";
import { sendCheckoutReviewReminders, type CheckoutReminderDeps } from "../server/cron/checkout-reminders.ts";

test("sendCheckoutReviewReminders reminds the host once per deposit after checkout, before the deadline", async () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const audits: Array<Record<string, unknown>> = [];
  const sent: Array<{ to: string; template: string; data?: Record<string, unknown> }> = [];
  let where: unknown;
  const deps: CheckoutReminderDeps = {
    db: {
      depositRequest: {
        findMany: async (args) => {
          where = args.where;
          // Emulates the `auditEvents: { none }` filter: deposits already reminded are skipped.
          return audits.some((a) => a.depositRequestId === "dep_1") ? [] : [{ id: "dep_1", publicSlug: "casa-sol", host: { email: "host@test.com" }, property: { name: "Casa Sol" } }];
        },
      },
      auditEvent: { create: async ({ data }) => { audits.push(data); return data; } },
    },
    notify: (async (input: { to: string; template: string; data?: Record<string, unknown> }) => { sent.push(input); return { sent: true }; }) as never,
  };

  assert.deepEqual(await sendCheckoutReviewReminders({ now }, deps), { remindedIds: ["dep_1"] });
  assert.deepEqual(await sendCheckoutReviewReminders({ now }, deps), { remindedIds: [] });
  assert.deepEqual(where, {
    status: { in: ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW"] },
    checkoutAt: { lte: now },
    reviewDeadlineAt: { gt: now },
    auditEvents: { none: { eventType: "CHECKOUT_REVIEW_REMINDER_SENT" } },
  });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].eventType, "CHECKOUT_REVIEW_REMINDER_SENT");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(sent.map((s) => [s.to, s.template, s.data?.depositSlug, s.data?.propertyName]), [["host@test.com", "CHECKOUT_REVIEW_REMINDER", "casa-sol", "Casa Sol"]]);
});
