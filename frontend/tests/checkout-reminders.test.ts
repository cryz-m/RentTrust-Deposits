import assert from "node:assert/strict";
import test from "node:test";
import type { SendNotificationResult } from "../server/notifications/service.ts";
import { sendCheckoutReviewReminders, type CheckoutReminderDeps } from "../server/cron/checkout-reminders.ts";

const NOW = new Date("2026-12-04T12:00:00Z");
const ROW = {
  id: "dep_1",
  publicSlug: "casa-sol",
  host: { email: "host@test.com" },
  property: { name: "Casa Sol" },
};

function delivery(status: SendNotificationResult["status"]): SendNotificationResult {
  return {
    ok: status !== "FAILED",
    status,
    mode: status === "SIMULATED" ? "simulated" : "resend",
    providerMessageId: status === "SENT" ? "msg_1" : null,
    ...(status === "FAILED" ? { error: "Resend API error (502)" } : {}),
  };
}

function recordingDb(audits: Array<Record<string, unknown>>, calls: string[]) {
  return {
    depositRequest: {
      // Emulates the `auditEvents: { none }` filter: a reminded deposit is skipped.
      findMany: async () => (audits.length > 0 ? [] : [ROW]),
    },
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        calls.push(`audit:${String(data.depositRequestId)}`);
        audits.push(data);
        return data;
      },
    },
  };
}

test("checkout reminders notify before auditing and remind the host once per deposit", async () => {
  const audits: Array<Record<string, unknown>> = [];
  const calls: string[] = [];
  let where: unknown;
  const deps: CheckoutReminderDeps = {
    db: {
      depositRequest: {
        findMany: async (args) => {
          where = args.where;
          return audits.length > 0 ? [] : [ROW];
        },
      },
      auditEvent: {
        create: async ({ data }) => {
          calls.push(`audit:${String(data.depositRequestId)}`);
          audits.push(data);
          return data;
        },
      },
    },
    notify: async (input) => {
      calls.push(`notify:${String(input.depositRequestId)}`);
      return delivery("SENT");
    },
  };

  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, deps), {
    remindedIds: ["dep_1"],
  });
  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, deps), { remindedIds: [] });
  assert.deepEqual(where, {
    status: { in: ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW"] },
    checkoutAt: { lte: NOW },
    reviewDeadlineAt: { gt: NOW },
    auditEvents: { none: { eventType: "CHECKOUT_REVIEW_REMINDER_SENT" } },
  });
  // The email must be attempted before the "sent" audit exists.
  assert.deepEqual(calls, ["notify:dep_1", "audit:dep_1"]);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].eventType, "CHECKOUT_REVIEW_REMINDER_SENT");
  assert.equal(audits[0].metadata && (audits[0].metadata as Record<string, unknown>).status, "SENT");
});

test("checkout reminders leave FAILED deliveries unaudited so the next run retries them", async () => {
  const audits: Array<Record<string, unknown>> = [];
  const calls: string[] = [];
  const results = [delivery("FAILED"), delivery("SENT")];
  const deps: CheckoutReminderDeps = {
    db: recordingDb(audits, calls),
    env: { NODE_ENV: "test" },
    notify: async (input) => {
      calls.push(`notify:${String(input.depositRequestId)}`);
      return results.shift()!;
    },
  };

  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, deps), { remindedIds: [] });
  assert.equal(audits.length, 0, "a failed email is not recorded as sent");

  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, deps), {
    remindedIds: ["dep_1"],
  });
  assert.deepEqual(calls, ["notify:dep_1", "notify:dep_1", "audit:dep_1"]);
  assert.equal(audits.length, 1);
});

test("checkout reminders treat SIMULATED as sent only outside production", async () => {
  const audits: Array<Record<string, unknown>> = [];
  const calls: string[] = [];
  const deps: CheckoutReminderDeps = {
    db: recordingDb(audits, calls),
    env: { NODE_ENV: "test" },
    notify: async () => delivery("SIMULATED"),
  };
  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, deps), {
    remindedIds: ["dep_1"],
  });
  assert.equal(audits[0].metadata && (audits[0].metadata as Record<string, unknown>).status, "SIMULATED");

  const productionAudits: Array<Record<string, unknown>> = [];
  const productionCalls: string[] = [];
  const productionDeps: CheckoutReminderDeps = {
    db: recordingDb(productionAudits, productionCalls),
    env: { NODE_ENV: "production" },
    notify: async () => delivery("SIMULATED"),
  };
  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, productionDeps), {
    remindedIds: [],
  });
  assert.equal(productionAudits.length, 0);
});

test("checkout reminders do not audit a thrown notification and retry on the next run", async () => {
  const audits: Array<Record<string, unknown>> = [];
  const calls: string[] = [];
  let attempts = 0;
  const deps: CheckoutReminderDeps = {
    db: recordingDb(audits, calls),
    env: { NODE_ENV: "production" },
    notify: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("EMAIL_PROVIDER_NOT_CONFIGURED");
      return delivery("SENT");
    },
  };

  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, deps), { remindedIds: [] });
  assert.equal(audits.length, 0);
  assert.deepEqual(await sendCheckoutReviewReminders({ now: NOW }, deps), {
    remindedIds: ["dep_1"],
  });
  assert.equal(audits.length, 1);
  assert.equal(calls.filter((call) => call.startsWith("audit:")).length, 1);
});
