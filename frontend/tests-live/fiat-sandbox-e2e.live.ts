/**
 * Opt-in fiat sandbox E2E (#70): scenarios 1 (successful payment), 2 (expired/cancelled) and 9 (release payout)
 * against a real provider sandbox.
 *
 * Never part of `pnpm test` (it lives in `tests-live/`). Run with `RT_FIAT_E2E=1 pnpm test:testnet`.
 * Credentials come only from the environment; nothing is hardcoded:
 *   RT_FIAT_SANDBOX_API_KEY, RT_FIAT_SANDBOX_WEBHOOK_SECRET
 * The deterministic equivalents of all scenarios run in CI from `tests/fiat-e2e-failure-injection.test.ts`.
 */
import test from "node:test";

const REQUIRED_ENV = ["RT_FIAT_SANDBOX_API_KEY", "RT_FIAT_SANDBOX_WEBHOOK_SECRET"];
const missing = REQUIRED_ENV.filter((key) => !process.env[key]?.trim());
const gate =
  process.env.RT_FIAT_E2E !== "1"
    ? "set RT_FIAT_E2E=1 to run against the fiat provider sandbox"
    : missing.length
      ? `missing env: ${missing.join(", ")}`
      : false;

// The sandbox provider adapter and off-ramp are not in this base, so every scenario stays skipped
// until #62/#63 land. The gate above is final: it must keep these out of normal runs.
const pending = (issue: string) =>
  gate || `TODO(${issue}): sandbox provider adapter not in this base`;

test(
  "sandbox scenario 1: intent -> checkout -> webhook -> confirm -> USDC -> fund escrow",
  { skip: pending("#62") },
  () => {},
);
test(
  "sandbox scenario 2: expired or cancelled checkout leaves no funded escrow",
  { skip: pending("#62") },
  () => {},
);
test(
  "sandbox scenario 9: release -> payout with provider payout ID and balanced ledger",
  { skip: pending("#63") },
  () => {},
);
