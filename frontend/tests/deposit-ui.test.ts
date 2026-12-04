import assert from "node:assert/strict";
import test from "node:test";
import { DASHBOARD_TABS, formatCountdown, getDepositStatusMeta, matchesDashboardTab } from "../lib/deposit-ui.ts";

test("matchesDashboardTab groups all deposit statuses into the expected tabs", () => {
  assert.equal(DASHBOARD_TABS.length, 5);
  assert.equal(matchesDashboardTab("PENDING_FUND", "pending"), true);
  assert.equal(matchesDashboardTab("CHECKED_IN", "active"), true);
  assert.equal(matchesDashboardTab("CHECKOUT_REVIEW", "checkout"), true);
  assert.equal(matchesDashboardTab("DISPUTE_OPEN", "dispute"), true);
  assert.equal(matchesDashboardTab("RELEASED", "completed"), true);
  assert.equal(matchesDashboardTab("RELEASED", "active"), false);
});

test("getDepositStatusMeta returns Spanish labels and expected tones", () => {
  assert.deepEqual(getDepositStatusMeta("CHECKOUT_REVIEW"), { label: "Por revisar", tone: "amber" });
  assert.deepEqual(getDepositStatusMeta("DISPUTE_OPEN"), { label: "En disputa", tone: "rose" });
  assert.deepEqual(getDepositStatusMeta("RELEASED"), { label: "Devuelto", tone: "emerald" });
  assert.deepEqual(getDepositStatusMeta("CANCELLED"), { label: "Cancelado", tone: "slate" });
});

test("formatCountdown formats remaining time and expired deadlines in Spanish", () => {
  const now = Date.UTC(2026, 0, 10, 12, 0, 0);
  const in18h24m = new Date(now + (18 * 60 + 24) * 60_000).toISOString();
  const expired = new Date(now - 60_000).toISOString();

  assert.equal(formatCountdown(in18h24m, now), "Auto-devolución en 18h 24m");
  assert.equal(formatCountdown(expired, now), "Vencido · listo para liberar");
  assert.equal(formatCountdown(null, now), null);
});
