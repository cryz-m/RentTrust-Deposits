import assert from "node:assert/strict";
import test from "node:test";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import {
  MAINNET_TRUSTLESS_WORK_API_URL,
  MAINNET_USDC_ISSUER,
  ProductionConfigError,
  assertProductionConfig,
  checkPlatformUsdcTrustline,
  findProductionConfigProblems,
  getConfiguredStellarNetwork,
  getRuntimeModes,
} from "../server/config/runtime-config.ts";
import { getAuditExportSigningKey } from "../server/compliance/audit-chain.ts";
import {
  isProductionEnvironment,
  screenDepositForRelease,
} from "../server/compliance/screening.ts";
import { getNetworkPassphrase } from "../server/stellar/transactions.ts";
import { getHealthReport, getHealthStatus, resetHealthCache } from "../server/health.ts";
import {
  NotificationConfigurationError,
  isResendConfigured,
  sendTransactionalNotification,
} from "../server/notifications/service.ts";
import {
  PAYMENT_RAIL_NOT_CONFIGURED,
  PaymentRailConfigurationError,
  getPaymentRailProvider,
  resolvePaymentRailMode,
} from "../server/payments/rail-provider.ts";
import { getEscrowErrorStatus } from "../server/deposits/escrow.ts";

const sponsor = Keypair.random();
const releaseSigner = Keypair.random();
const disputeResolver = Keypair.random();
const platform = Keypair.random();

/** Complete mainnet configuration except the payment rail, which has no live provider yet. */
function productionEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: "production",
    APP_ENV: "production",
    DATABASE_URL: "postgresql://db/prod",
    SESSION_SECRET: "s".repeat(48),
    KYC_ENCRYPTION_KEY: "k".repeat(64),
    CRON_SECRET: "c".repeat(32),
    NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET",
    STELLAR_HORIZON_URL: "https://horizon.stellar.org",
    STELLAR_NETWORK_PASSPHRASE: Networks.PUBLIC,
    STELLAR_USDC_ASSET_ISSUER: MAINNET_USDC_ISSUER,
    STELLAR_SPONSOR_SECRET_KEY: sponsor.secret(),
    TRUSTLESS_WORK_API_URL: MAINNET_TRUSTLESS_WORK_API_URL,
    TRUSTLESS_WORK_API_KEY: "tw_live_key",
    TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: releaseSigner.secret(),
    TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: disputeResolver.secret(),
    TRUSTLESS_WORK_PLATFORM_ADDRESS: platform.publicKey(),
    TRUSTLESS_WORK_PLATFORM_FEE_PERCENT: "1",
    EMBEDDED_WALLET_PROVIDER: "privy",
    EMBEDDED_WALLET_APP_ID: "privy-app",
    EMBEDDED_WALLET_APP_SECRET: "privy-secret",
    EMAIL_PROVIDER_API_KEY: "re_live_key",
    // "manual" is implemented by the screening module but is not production-ready,
    // so it is the closest thing to a complete configuration today.
    SANCTIONS_SCREENING_PROVIDER: "manual",
    STORAGE_ENDPOINT: "https://r2.example",
    STORAGE_BUCKET: "evidence",
    STORAGE_ACCESS_KEY_ID: "ak",
    STORAGE_SECRET_ACCESS_KEY: "sk",
    ...overrides,
  };
}

const developmentEnv = {
  NODE_ENV: "development",
  EMAIL_PROVIDER_API_KEY: "replace-with-email-provider-api-key",
};

/** Runs `fn` with `vars` applied to `process.env`, restoring every value afterwards. */
function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const env = process.env as Record<string, string | undefined>;
  const previous = Object.fromEntries(Object.keys(vars).map((name) => [name, env[name]]));
  for (const [name, value] of Object.entries(vars)) {
    if (value === undefined) delete env[name];
    else env[name] = value;
  }
  try {
    return fn();
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete env[name];
      else env[name] = value;
    }
  }
}

test("production detection: APP_ENV only overrides for values it recognizes", () => {
  // [APP_ENV, result on NODE_ENV=production, result on NODE_ENV=development]
  const cases: Array<[string | undefined, boolean, boolean]> = [
    // A known production name is production, whatever NODE_ENV says.
    ["production", true, true],
    ["prod", true, true],
    ["mainnet", true, true],
    [" Production ", true, true],
    // Known non-production names keep the deployed-staging behavior.
    ["development", false, false],
    ["dev", false, false],
    ["local", false, false],
    ["test", false, false],
    ["staging", false, false],
    ["preview", false, false],
    ["  staging  ", false, false],
    // Empty, whitespace-only or misspelled APP_ENV falls back to NODE_ENV.
    ["", true, false],
    ["   ", true, false],
    ["prodution", true, false],
    [undefined, true, false],
  ];
  for (const [APP_ENV, onProduction, onDevelopment] of cases) {
    assert.equal(
      isProductionEnvironment({ NODE_ENV: "production", APP_ENV }),
      onProduction,
      `APP_ENV=${JSON.stringify(APP_ENV)} on NODE_ENV=production`,
    );
    assert.equal(
      isProductionEnvironment({ NODE_ENV: "development", APP_ENV }),
      onDevelopment,
      `APP_ENV=${JSON.stringify(APP_ENV)} on NODE_ENV=development`,
    );
  }
  assert.equal(isProductionEnvironment({}), false);
  assert.equal(isProductionEnvironment({ NODE_ENV: "  production  " }), true);
});

test("production detection: an empty or misspelled APP_ENV never disables the production guards", async () => {
  for (const APP_ENV of ["", "   ", "prodution"]) {
    const env = productionEnv({ APP_ENV });
    assert.throws(() => assertProductionConfig(env), ProductionConfigError);
    assert.equal(resolvePaymentRailMode(env), "not-configured");
    // Unconfigured screening blocks in production instead of returning the dev no-op.
    assert.equal(
      (
        await screenDepositForRelease(
          { depositRequestId: "dep_1" },
          { env: { NODE_ENV: "production", APP_ENV } },
        )
      ).status,
      "ERROR",
    );
    assert.equal(
      (
        await screenDepositForRelease(
          { depositRequestId: "dep_1" },
          { env: { NODE_ENV: "development", APP_ENV } },
        )
      ).status,
      "CLEAR",
    );
  }
});

test("stellar passphrase: the signer normalizes the network like the validator does", () => {
  const cases: Array<[string | undefined, string]> = [
    ["MAINNET", Networks.PUBLIC],
    ["mainnet", Networks.PUBLIC],
    [" MAINNET ", Networks.PUBLIC],
    ["TESTNET", Networks.TESTNET],
    ["testnet", Networks.TESTNET],
    [undefined, Networks.TESTNET],
  ];
  for (const [network, passphrase] of cases) {
    withEnv({ NEXT_PUBLIC_STELLAR_NETWORK: network, STELLAR_NETWORK_PASSPHRASE: undefined }, () => {
      assert.equal(getNetworkPassphrase(), passphrase, `NEXT_PUBLIC_STELLAR_NETWORK=${network}`);
      assert.equal(
        getConfiguredStellarNetwork({ NEXT_PUBLIC_STELLAR_NETWORK: network }) === "MAINNET",
        passphrase === Networks.PUBLIC,
        `validator and signer disagree for NEXT_PUBLIC_STELLAR_NETWORK=${network}`,
      );
    });
  }
});

test("stellar passphrase: an explicit STELLAR_NETWORK_PASSPHRASE still wins", () => {
  withEnv(
    { NEXT_PUBLIC_STELLAR_NETWORK: "mainnet", STELLAR_NETWORK_PASSPHRASE: ` ${Networks.TESTNET} ` },
    () => assert.equal(getNetworkPassphrase(), Networks.TESTNET),
  );
});

test("payment rail: production refuses every provider with PAYMENT_RAIL_NOT_CONFIGURED", () => {
  for (const env of [
    { NODE_ENV: "production" },
    { NODE_ENV: "production", PAYMENT_RAIL_MODE: "mock" },
    { NODE_ENV: "development", APP_ENV: "production", PAYMENT_RAIL_MODE: "mock" },
    { APP_ENV: "mainnet", PAYMENT_RAIL_MODE: "mock" },
  ]) {
    assert.throws(
      () => getPaymentRailProvider(env),
      (error: unknown) =>
        error instanceof PaymentRailConfigurationError &&
        error.code === PAYMENT_RAIL_NOT_CONFIGURED &&
        error.status === 503,
    );
  }
  const mapped = getEscrowErrorStatus(new PaymentRailConfigurationError("x"));
  assert.equal(mapped.status, 503);
});

test("a MAINNET build never skips the production guards because APP_ENV says staging", async () => {
  const env = productionEnv({ APP_ENV: "staging", PAYMENT_RAIL_MODE: "mock" });
  assert.throws(() => assertProductionConfig(env), ProductionConfigError);
  assert.equal(resolvePaymentRailMode(env), "not-configured");
  assert.throws(() => getPaymentRailProvider(env), PaymentRailConfigurationError);
  // TESTNET staging keeps the documented opt-in mock.
  assert.equal(
    resolvePaymentRailMode({
      NODE_ENV: "production",
      APP_ENV: "staging",
      NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET",
      PAYMENT_RAIL_MODE: "mock",
    }),
    "mock",
  );
});

test("payment rail: the mock needs an explicit flag on deployed non-production builds", () => {
  assert.throws(
    () => getPaymentRailProvider({ NODE_ENV: "production", APP_ENV: "staging" }),
    PaymentRailConfigurationError,
  );
  assert.throws(
    () =>
      getPaymentRailProvider({
        NODE_ENV: "production",
        APP_ENV: "staging",
        PAYMENT_RAIL_MODE: "live",
      }),
    PaymentRailConfigurationError,
  );
  assert.equal(
    getPaymentRailProvider({
      NODE_ENV: "production",
      APP_ENV: "staging",
      PAYMENT_RAIL_MODE: "mock",
    }).constructor.name,
    "TestnetMockRailProvider",
  );
  // Local dev and tests keep the simulated default.
  assert.equal(resolvePaymentRailMode({ NODE_ENV: "development" }), "mock");
  assert.equal(resolvePaymentRailMode({ NODE_ENV: "test" }), "mock");
  assert.equal(
    resolvePaymentRailMode({ NODE_ENV: "development", PAYMENT_RAIL_MODE: "unknown" }),
    "not-configured",
  );
});

test("email: production without a provider throws before rendering or auditing", async () => {
  const audits: unknown[] = [];
  const db = {
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => audits.push(data),
    },
  };
  for (const key of [undefined, "replace-with-email-provider-api-key"]) {
    await assert.rejects(
      () =>
        sendTransactionalNotification(
          { to: "guest@example.com", template: "DEPOSIT_FUNDED", depositRequestId: "dep_1" },
          { db, env: { NODE_ENV: "production", EMAIL_PROVIDER_API_KEY: key } },
        ),
      (error: unknown) => error instanceof NotificationConfigurationError && error.status === 503,
    );
  }
  assert.equal(audits.length, 0);
});

test("email: simulated mode outside production is reported as SIMULATED, never SENT", async () => {
  const audits: Array<Record<string, unknown>> = [];
  const db = {
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => audits.push(data),
    },
  };
  let fetched = false;
  const result = await sendTransactionalNotification(
    { to: "guest@example.com", template: "DEPOSIT_FUNDED", depositRequestId: "dep_1" },
    {
      db,
      env: { NODE_ENV: "production", APP_ENV: "staging" },
      fetch: async () => {
        fetched = true;
        return new Response("{}");
      },
    },
  );
  assert.equal(result.status, "SIMULATED");
  assert.equal(result.mode, "simulated");
  assert.equal(fetched, false);
  assert.equal(audits[0].eventType, "NOTIFICATION_SIMULATED");
});

test("production config: a complete mainnet setup only lacks a live rail and a real screening provider", () => {
  assert.deepEqual(findProductionConfigProblems(productionEnv()), [
    "PAYMENT_RAIL_MODE has no usable rail (PAYMENT_RAIL_NOT_CONFIGURED)",
    "SANCTIONS_SCREENING_PROVIDER must be a real screening provider",
  ]);
});

test("production config: names every missing or placeholder variable without leaking values", () => {
  const env = productionEnv({
    TRUSTLESS_WORK_API_KEY: "replace-with-trustless-work-api-key",
    STELLAR_SPONSOR_SECRET_KEY: undefined,
    TRUSTLESS_WORK_PLATFORM_ADDRESS: "G_REPLACE_WITH_PLATFORM_ADDRESS",
    EMBEDDED_WALLET_APP_SECRET: "",
    EMAIL_PROVIDER_API_KEY: undefined,
  });
  const problems = findProductionConfigProblems(env);
  for (const name of [
    "TRUSTLESS_WORK_API_KEY is missing",
    "STELLAR_SPONSOR_SECRET_KEY is missing",
    "TRUSTLESS_WORK_PLATFORM_ADDRESS is missing",
    "EMBEDDED_WALLET_APP_SECRET is missing",
    "EMAIL_PROVIDER_API_KEY is missing",
  ]) {
    assert.ok(problems.includes(name), name);
  }
  const serialized = JSON.stringify(problems);
  for (const secret of [
    releaseSigner.secret(),
    disputeResolver.secret(),
    "privy-app",
    "k".repeat(64),
  ]) {
    assert.equal(serialized.includes(secret), false);
  }
});

test("production config: rejects Testnet values, malformed keys and shared role keys on mainnet", () => {
  const problems = findProductionConfigProblems(
    productionEnv({
      STELLAR_USDC_ASSET_ISSUER: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      TRUSTLESS_WORK_API_URL: "https://dev.api.trustlesswork.com",
      STELLAR_HORIZON_URL: "https://horizon-testnet.stellar.org",
      STELLAR_NETWORK_PASSPHRASE: Networks.TESTNET,
      STELLAR_SPONSOR_SECRET_KEY: "SNOTAVALIDSEED",
      TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: releaseSigner.secret(),
      SANCTIONS_SCREENING_PROVIDER: "noop",
    }),
  );
  for (const expected of [
    `STELLAR_USDC_ASSET_ISSUER must be the mainnet USDC issuer (${MAINNET_USDC_ISSUER})`,
    `TRUSTLESS_WORK_API_URL points to the Testnet API (mainnet: ${MAINNET_TRUSTLESS_WORK_API_URL})`,
    "STELLAR_HORIZON_URL points to Testnet",
    "STELLAR_NETWORK_PASSPHRASE does not match MAINNET",
    "STELLAR_SPONSOR_SECRET_KEY is not a valid Stellar secret seed",
    "TRUSTLESS_WORK_RELEASE_SIGNER_SECRET and TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET must be different keys",
    "SANCTIONS_SCREENING_PROVIDER must be a real screening provider",
  ]) {
    assert.ok(problems.includes(expected), expected);
  }
  assert.ok(
    findProductionConfigProblems(
      productionEnv({ NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET" }),
    ).includes("NEXT_PUBLIC_STELLAR_NETWORK must be MAINNET in production"),
  );
});

test("production config: rejects sanctions providers the screening module does not implement", () => {
  const unknown = findProductionConfigProblems(
    productionEnv({ SANCTIONS_SCREENING_PROVIDER: "complyadvantage" }),
  );
  const problem = unknown.find((entry) =>
    entry.startsWith("SANCTIONS_SCREENING_PROVIDER is not implemented"),
  );
  assert.ok(problem, "unknown provider is reported explicitly");
  assert.match(problem, /manual, noop/);
  assert.equal(
    unknown.includes("SANCTIONS_SCREENING_PROVIDER must be a real screening provider"),
    false,
  );

  // The two providers that do exist are still refused in production.
  for (const provider of ["manual", "noop"]) {
    assert.ok(
      findProductionConfigProblems(
        productionEnv({ SANCTIONS_SCREENING_PROVIDER: provider }),
      ).includes("SANCTIONS_SCREENING_PROVIDER must be a real screening provider"),
      provider,
    );
  }
  // Missing or placeholder values keep the missing-variable message.
  for (const provider of [undefined, "", "replace-with-sanctions-provider"]) {
    const problems = findProductionConfigProblems(
      productionEnv({ SANCTIONS_SCREENING_PROVIDER: provider }),
    );
    assert.ok(problems.includes("SANCTIONS_SCREENING_PROVIDER is missing"), String(provider));
    assert.equal(
      problems.some((entry) => entry.startsWith("SANCTIONS_SCREENING_PROVIDER is not implemented")),
      false,
      String(provider),
    );
  }
});

test("startup guard: production with problems throws, development and staging do not", async () => {
  assert.throws(() => assertProductionConfig(productionEnv()), ProductionConfigError);
  assert.throws(
    () => assertProductionConfig({ NODE_ENV: "production" }),
    (error: unknown) => {
      assert.ok(error instanceof ProductionConfigError);
      assert.ok(error.problems.includes("TRUSTLESS_WORK_API_KEY is missing"));
      return true;
    },
  );
  assert.doesNotThrow(() => assertProductionConfig(developmentEnv));
  assert.doesNotThrow(() => assertProductionConfig({ NODE_ENV: "production", APP_ENV: "staging" }));
});

function horizon(
  status: number,
  balances: Array<{ asset_code?: string; asset_issuer?: string }> = [],
) {
  const calls: string[] = [];
  const fetchFn = (async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify({ balances }), { status });
  }) as typeof fetch;
  return { fetchFn, calls };
}

test("startup validation is static: it never calls Horizon", () => {
  const original = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error("startup must not use the network");
  }) as typeof fetch;
  try {
    assert.throws(
      () => assertProductionConfig(productionEnv()),
      (error: unknown) => {
        assert.ok(error instanceof ProductionConfigError);
        assert.deepEqual(error.problems, [
          "PAYMENT_RAIL_MODE has no usable rail (PAYMENT_RAIL_NOT_CONFIGURED)",
          "SANCTIONS_SCREENING_PROVIDER must be a real screening provider",
        ]);
        return true;
      },
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("payment rail: only mock exists; sandbox and live are refused until implemented", () => {
  for (const mode of ["sandbox", "live"]) {
    assert.equal(
      resolvePaymentRailMode({ NODE_ENV: "development", PAYMENT_RAIL_MODE: mode }),
      "not-configured",
    );
  }
  assert.equal(
    resolvePaymentRailMode({ NODE_ENV: "development", PAYMENT_RAIL_MODE: " Mock " }),
    "mock",
  );
  // The old variable name is not read any more.
  assert.equal(
    resolvePaymentRailMode({
      NODE_ENV: "production",
      APP_ENV: "staging",
      PAYMENT_RAIL_PROVIDER: "testnet-mock",
    }),
    "not-configured",
  );
});

test("TRUSTLESS_WORK_PLATFORM_FEE_BPS is no longer special-cased", () => {
  const problems = findProductionConfigProblems(
    productionEnv({ TRUSTLESS_WORK_PLATFORM_FEE_BPS: "100" }),
  );
  assert.equal(
    problems.some((problem) => problem.includes("FEE_BPS")),
    false,
  );
});

test("health reports the platform trustline, caches it and degrades only on a definitive failure", async () => {
  resetHealthCache();
  const now = new Date("2026-12-07T00:00:00.000Z");
  const missing = horizon(404);
  const health = await getHealthReport(productionEnv(), now, missing.fetchFn);
  assert.equal(health.status, "degraded");
  assert.deepEqual(health.platformTrustline, {
    checked: true,
    ok: false,
    reason: "ACCOUNT_NOT_FOUND",
  });
  assert.equal(health.configured, false);
  await getHealthReport(productionEnv(), now, missing.fetchFn);
  assert.equal(missing.calls.length, 1, "second call within the TTL is served from cache");

  resetHealthCache();
  const ok = horizon(200, [{ asset_code: "USDC", asset_issuer: MAINNET_USDC_ISSUER }]);
  const staging = {
    NODE_ENV: "production",
    APP_ENV: "staging",
    PAYMENT_RAIL_MODE: "mock",
    TRUSTLESS_WORK_PLATFORM_ADDRESS: platform.publicKey(),
    STELLAR_HORIZON_URL: "https://horizon.stellar.org",
    STELLAR_USDC_ASSET_ISSUER: MAINNET_USDC_ISSUER,
    NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET",
  };
  const withTrustline = await getHealthReport(staging, now, ok.fetchFn);
  assert.deepEqual(withTrustline.platformTrustline, { checked: true, ok: true, reason: null });

  resetHealthCache();
  const outage = (async () => {
    throw new Error("down");
  }) as typeof fetch;
  const unavailable = await getHealthReport(productionEnv(), now, outage);
  assert.deepEqual(unavailable.platformTrustline, {
    checked: true,
    ok: false,
    reason: "HORIZON_UNAVAILABLE",
  });

  resetHealthCache();
  const dev = await getHealthReport(developmentEnv, now, outage);
  assert.equal(dev.status, "ok");
  assert.deepEqual(dev.platformTrustline, {
    checked: false,
    ok: null,
    reason: "ADDRESS_NOT_CONFIGURED",
  });
  assert.equal(dev.configured, false);
});

test("trustline: platform address needs a USDC trustline with the configured issuer", async () => {
  const env = productionEnv();
  const ok = horizon(200, [{ asset_code: "USDC", asset_issuer: MAINNET_USDC_ISSUER }]);
  assert.deepEqual(await checkPlatformUsdcTrustline(env, ok.fetchFn), {
    ok: true,
    address: platform.publicKey(),
  });
  assert.equal(ok.calls[0], `https://horizon.stellar.org/accounts/${platform.publicKey()}`);

  const wrongIssuer = horizon(200, [
    {
      asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    },
  ]);
  assert.equal((await checkPlatformUsdcTrustline(env, wrongIssuer.fetchFn)).ok, false);
  assert.deepEqual(await checkPlatformUsdcTrustline(env, horizon(404).fetchFn), {
    ok: false,
    reason: "ACCOUNT_NOT_FOUND",
    address: platform.publicKey(),
  });
  assert.deepEqual(
    await checkPlatformUsdcTrustline(env, (async () => {
      throw new Error("down");
    }) as typeof fetch),
    { ok: false, reason: "HORIZON_UNAVAILABLE", address: platform.publicKey() },
  );
  assert.deepEqual(await checkPlatformUsdcTrustline({}, horizon(200).fetchFn), {
    ok: false,
    reason: "ADDRESS_NOT_CONFIGURED",
    address: null,
  });
});

test("health reports modes and missing configuration without secret values", () => {
  const dev = getHealthStatus(developmentEnv, new Date("2026-12-07T00:00:00.000Z"));
  assert.equal(dev.status, "ok");
  assert.equal(dev.modes.production, false);
  assert.equal(dev.modes.trustlessWork, "simulated");
  assert.equal(dev.modes.paymentRail, "mock");
  assert.equal(dev.modes.email, "simulated");
  assert.equal(dev.modes.embeddedWallet, "deterministic-dev");
  assert.equal(dev.modes.stellarSponsor, "unsponsored");
  assert.ok(dev.missingConfiguration.includes("TRUSTLESS_WORK_API_KEY is missing"));

  const env = productionEnv();
  const prod = getHealthStatus(env);
  assert.equal(prod.status, "degraded");
  assert.equal(prod.stellarNetwork, "MAINNET");
  assert.deepEqual(
    { ...prod.modes },
    {
      environment: "production",
      production: true,
      stellarNetwork: "MAINNET",
      trustlessWork: "live",
      paymentRail: "not-configured",
      email: "resend",
      embeddedWallet: "privy",
      stellarSponsor: "configured",
      platformKeys: "configured",
      sanctionsScreening: "manual",
      storage: "configured",
    },
  );
  const serialized = JSON.stringify(prod);
  for (const [name, value] of Object.entries(env)) {
    if (
      !value ||
      value.length < 4 ||
      [
        "NODE_ENV",
        "APP_ENV",
        "NEXT_PUBLIC_STELLAR_NETWORK",
        "SANCTIONS_SCREENING_PROVIDER",
        "EMBEDDED_WALLET_PROVIDER",
      ].includes(name)
    )
      continue;
    assert.equal(serialized.includes(value), false, `health leaked ${name}`);
  }
});

test("health degrades when a deployed non-production build refuses its integration fallbacks", () => {
  // NODE_ENV=production makes the code refuse dev fallbacks, but APP_ENV=staging
  // keeps production=false. Such a build cannot escrow, pay or create wallets.
  const staging = getHealthStatus({
    NODE_ENV: "production",
    APP_ENV: "staging",
    PAYMENT_RAIL_MODE: "mock",
  });
  assert.equal(staging.modes.production, false);
  assert.equal(staging.modes.paymentRail, "mock");
  assert.equal(staging.modes.trustlessWork, "not-configured");
  assert.equal(staging.modes.embeddedWallet, "not-configured");
  assert.equal(staging.status, "degraded");

  // Simulated modes stay healthy outside production, and missing production
  // variables alone do not degrade a staging build when every hard dependency
  // is configured.
  const readyStaging = getHealthStatus({
    NODE_ENV: "production",
    APP_ENV: "staging",
    PAYMENT_RAIL_MODE: "mock",
    TRUSTLESS_WORK_API_KEY: "tw_staging_key",
    EMBEDDED_WALLET_PROVIDER: "privy",
    EMBEDDED_WALLET_APP_ID: "privy-app",
    EMBEDDED_WALLET_APP_SECRET: "privy-secret",
    STELLAR_SPONSOR_SECRET_KEY: sponsor.secret(),
    TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: releaseSigner.secret(),
    TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: disputeResolver.secret(),
    // NODE_ENV=production is a strict environment: role separation requires an
    // explicit platform address distinct from disputeResolver (#79).
    TRUSTLESS_WORK_PLATFORM_ADDRESS: Keypair.random().publicKey(),
  });
  assert.equal(readyStaging.checks.platformRoles.ok, true);
  assert.equal(readyStaging.status, "ok");

  const stagingWithoutPlatformAddress = getHealthStatus({
    NODE_ENV: "production",
    APP_ENV: "staging",
    PAYMENT_RAIL_MODE: "mock",
    TRUSTLESS_WORK_API_KEY: "tw_staging_key",
    EMBEDDED_WALLET_PROVIDER: "privy",
    EMBEDDED_WALLET_APP_ID: "privy-app",
    EMBEDDED_WALLET_APP_SECRET: "privy-secret",
    STELLAR_SPONSOR_SECRET_KEY: sponsor.secret(),
    TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: releaseSigner.secret(),
    TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: disputeResolver.secret(),
  });
  assert.equal(stagingWithoutPlatformAddress.checks.platformRoles.ok, false);
  assert.equal(stagingWithoutPlatformAddress.status, "degraded");
  assert.ok(readyStaging.missingConfiguration.length > 0);
});

test("runtime modes: environment and production cannot contradict", () => {
  const cases: Array<Record<string, string | undefined>> = [
    { APP_ENV: "", NODE_ENV: "production" },
    { APP_ENV: "   ", NODE_ENV: "production" },
    { APP_ENV: "prodution", NODE_ENV: "production" },
    { APP_ENV: "prod", NODE_ENV: "development" },
    { APP_ENV: "mainnet" },
    { APP_ENV: " Production ", NODE_ENV: "development" },
    { APP_ENV: "staging", NODE_ENV: "production" },
    { APP_ENV: "development", NODE_ENV: "production" },
    { NODE_ENV: "production" },
    { NODE_ENV: "test" },
    {},
  ];
  for (const env of cases) {
    const modes = getRuntimeModes(env);
    assert.equal(modes.production, modes.environment === "production", JSON.stringify(env));
  }
  assert.equal(getRuntimeModes({ APP_ENV: "", NODE_ENV: "production" }).environment, "production");
  assert.equal(getRuntimeModes({ APP_ENV: "   ", NODE_ENV: "production" }).production, true);
  assert.equal(getRuntimeModes({ APP_ENV: "prodution", NODE_ENV: "production" }).production, true);
});

test("runtime modes treat .env.example placeholders as not configured", () => {
  const modes = getRuntimeModes({
    NODE_ENV: "development",
    TRUSTLESS_WORK_API_KEY: "replace-with-trustless-work-api-key",
    STELLAR_SPONSOR_SECRET_KEY: "replace-with-sponsor-secret",
    EMBEDDED_WALLET_PROVIDER: "privy",
    NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID: "replace-with-privy-app-id",
    EMBEDDED_WALLET_APP_SECRET: "replace-with-privy-app-secret",
  });
  assert.equal(modes.trustlessWork, "simulated");
  assert.equal(modes.stellarSponsor, "unsponsored");
  assert.equal(modes.embeddedWallet, "deterministic-dev");
});

test("runtime modes mark dev fallbacks as not-configured when NODE_ENV=production (staging)", () => {
  const modes = getRuntimeModes({
    NODE_ENV: "production",
    APP_ENV: "staging",
    PAYMENT_RAIL_MODE: "mock",
  });
  assert.equal(modes.production, false);
  assert.equal(modes.trustlessWork, "not-configured");
  assert.equal(modes.embeddedWallet, "not-configured");
  assert.equal(modes.stellarSponsor, "not-configured");
  assert.equal(modes.platformKeys, "not-configured");
  assert.equal(modes.paymentRail, "mock");
  assert.equal(modes.email, "simulated");
});

test("MAINNET with APP_ENV=staging fails closed across screening, email, audit export and health", async () => {
  const mainnetStaging: Record<string, string | undefined> = {
    NODE_ENV: "production",
    APP_ENV: "staging",
    NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET",
    TRUSTLESS_WORK_API_KEY: "tw_live_key",
    EMBEDDED_WALLET_PROVIDER: "privy",
    EMBEDDED_WALLET_APP_ID: "privy-app",
    EMBEDDED_WALLET_APP_SECRET: "privy-secret",
    STELLAR_SPONSOR_SECRET_KEY: sponsor.secret(),
    TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: releaseSigner.secret(),
    TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: disputeResolver.secret(),
  };

  const screening = await screenDepositForRelease(
    { depositRequestId: "dep_1" },
    { env: mainnetStaging },
  );
  assert.equal(screening.status, "ERROR");

  await assert.rejects(
    () =>
      sendTransactionalNotification(
        { to: "guest@example.com", template: "DEPOSIT_FUNDED", depositRequestId: "dep_1" },
        {
          db: { auditEvent: { create: async () => ({}) } },
          env: mainnetStaging,
        },
      ),
    NotificationConfigurationError,
  );

  assert.throws(
    () => getAuditExportSigningKey(mainnetStaging as NodeJS.ProcessEnv),
    /AUDIT_EXPORT_SIGNING_KEY environment variable is required/,
  );

  const health = getHealthStatus(mainnetStaging);
  assert.equal(health.status, "degraded");
});

test("isResendConfigured rejects case-variant placeholder values", () => {
  for (const key of [
    undefined,
    "",
    "   ",
    "REPLACE-WITH-EMAIL-PROVIDER-API-KEY",
    "prefix_replace_with_key",
    "my-PLACEHOLDER-key",
  ]) {
    assert.equal(isResendConfigured({ EMAIL_PROVIDER_API_KEY: key }), false, String(key));
  }
  assert.equal(isResendConfigured({ EMAIL_PROVIDER_API_KEY: "re_live_123" }), true);
});
