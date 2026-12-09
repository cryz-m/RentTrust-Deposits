import assert from "node:assert/strict";
import test from "node:test";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { getHealthStatus, validateStartupConfiguration } from "../server/health.ts";
import {
  PlatformRoleSeparationError,
  assertDistinctPlatformRoles,
  getPlatformAddress,
  getPlatformKeypair,
  validatePlatformRoleSeparation,
} from "../server/stellar/platform-keys.ts";
import { StellarConfigurationError } from "../server/stellar/sponsor.ts";
import { getNetworkPassphrase, transactionHashHex } from "../server/stellar/transactions.ts";
import {
  DeterministicTestnetWalletProvider,
  PrivyWalletProvider,
  UserSigningAuthorizationError,
  getEmbeddedWalletProvider,
  getUserWalletSigningMode,
  signUserTransactionXdr,
  type EmbeddedWalletProvider,
  type WalletUserStore,
} from "../server/wallet/embedded-wallet.ts";

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> | T {
  const env = process.env as Record<string, string | undefined>;
  const prev = Object.fromEntries(Object.keys(vars).map((k) => [k, env[k]]));
  Object.assign(env, vars);
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete env[k];
  try {
    const result = fn();
    if (result instanceof Promise) {
      return result.finally(() => {
        for (const [k, v] of Object.entries(prev)) {
          if (v === undefined) delete env[k];
          else env[k] = v;
        }
      });
    }
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    return result;
  } catch (err) {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
    throw err;
  }
}

function unsignedFor(publicKey: string): string {
  return new TransactionBuilder(new Account(publicKey, "1"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.manageData({ name: "tw:fund", value: "dep_hardening" }))
    .setTimeout(300)
    .build()
    .toXDR();
}

function memoryStore(initial: Record<string, { stellarPublicKey: string | null; embeddedWalletId: string | null }> = {}): WalletUserStore {
  const rows = new Map(Object.entries(initial));
  return {
    async findUnique({ where }) {
      return rows.get(where.id) ?? { stellarPublicKey: null, embeddedWalletId: null };
    },
    async update({ where, data }) {
      rows.set(where.id, data);
    },
  };
}

function fakePrivyProvider(signerKeypair: Keypair): EmbeddedWalletProvider {
  return {
    name: "privy",
    async provisionWallet() {
      return { publicKey: signerKeypair.publicKey(), walletId: "wal_privy_1" };
    },
    async signXdr({ xdr }) {
      const tx = TransactionBuilder.fromXDR(xdr, getNetworkPassphrase());
      tx.sign(signerKeypair);
      return tx.toXDR();
    },
  };
}

test("identical releaseSigner and disputeResolver secrets fail with PlatformRoleSeparationError in any environment", () => {
  const shared = Keypair.random().secret();
  withEnv(
    {
      NODE_ENV: "test",
      NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET",
      TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: shared,
      TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: shared,
      TRUSTLESS_WORK_PLATFORM_ADDRESS: undefined,
    },
    () => {
      assert.throws(() => validatePlatformRoleSeparation(), PlatformRoleSeparationError);
      assert.throws(() => assertDistinctPlatformRoles(), PlatformRoleSeparationError);
      assert.throws(() => getPlatformKeypair("releaseSigner"), PlatformRoleSeparationError);
      assert.throws(() => getPlatformAddress(), PlatformRoleSeparationError);
    },
  );
});

test("distinct releaseSigner and disputeResolver keys pass validatePlatformRoleSeparation", () => {
  const release = Keypair.random();
  const resolver = Keypair.random();
  const platform = Keypair.random();

  withEnv(
    {
      NODE_ENV: "production",
      NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET",
      SESSION_SECRET: "prod-session-secret-0123456789abcdef",
      TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: release.secret(),
      TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: resolver.secret(),
      TRUSTLESS_WORK_PLATFORM_ADDRESS: platform.publicKey(),
    },
    () => {
      const res = validatePlatformRoleSeparation();
      assert.equal(res.releaseSignerPublicKey, release.publicKey());
      assert.equal(res.disputeResolverPublicKey, resolver.publicKey());
      assert.equal(res.platformAddress, platform.publicKey());
      assert.equal(res.strictEnvironment, true);
      assert.equal(getPlatformKeypair("releaseSigner").publicKey(), release.publicKey());
      assert.equal(getPlatformKeypair("disputeResolver").publicKey(), resolver.publicKey());
      assert.equal(getPlatformAddress(), platform.publicKey());
    },
  );
});

test("production or MAINNET requires explicit TRUSTLESS_WORK_PLATFORM_ADDRESS distinct from disputeResolver", () => {
  const release = Keypair.random();
  const resolver = Keypair.random();

  withEnv(
    {
      NODE_ENV: "test",
      NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET",
      TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: release.secret(),
      TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: resolver.secret(),
      TRUSTLESS_WORK_PLATFORM_ADDRESS: undefined,
    },
    () => {
      assert.throws(() => validatePlatformRoleSeparation(), StellarConfigurationError);
    },
  );

  withEnv(
    {
      NODE_ENV: "production",
      NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET",
      TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: release.secret(),
      TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: resolver.secret(),
      TRUSTLESS_WORK_PLATFORM_ADDRESS: resolver.publicKey(),
    },
    () => {
      assert.throws(() => validatePlatformRoleSeparation(), PlatformRoleSeparationError);
    },
  );
});

test("MAINNET or NODE_ENV=production without Privy config fails closed and never falls back to deterministic keys", () => {
  for (const envCase of [
    { NODE_ENV: "production", NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET" },
    { NODE_ENV: "development", NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET" },
  ]) {
    withEnv(
      {
        ...envCase,
        EMBEDDED_WALLET_PROVIDER: "privy",
        EMBEDDED_WALLET_APP_ID: "replace-with-embedded-wallet-app-id",
        NEXT_PUBLIC_EMBEDDED_WALLET_APP_ID: undefined,
        EMBEDDED_WALLET_APP_SECRET: "real-secret",
      },
      () => {
        assert.throws(() => getEmbeddedWalletProvider(), StellarConfigurationError);
        assert.throws(() => new DeterministicTestnetWalletProvider("dev-secret"), StellarConfigurationError);
      },
    );

    withEnv(
      {
        ...envCase,
        EMBEDDED_WALLET_PROVIDER: undefined,
        EMBEDDED_WALLET_APP_ID: "app_real",
        EMBEDDED_WALLET_APP_SECRET: "secret_real",
      },
      () => {
        assert.throws(() => getEmbeddedWalletProvider(), StellarConfigurationError);
      },
    );
  }

  withEnv(
    {
      NODE_ENV: "production",
      NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET",
      EMBEDDED_WALLET_PROVIDER: "privy",
      EMBEDDED_WALLET_APP_ID: "app_live",
      EMBEDDED_WALLET_APP_SECRET: "secret_live",
    },
    () => {
      assert.ok(getEmbeddedWalletProvider() instanceof PrivyWalletProvider);
    },
  );
});

test("USER_WALLET_SIGNING_MODE defaults to user-controlled and rejects invalid values", () => {
  withEnv({ USER_WALLET_SIGNING_MODE: undefined }, () => {
    assert.equal(getUserWalletSigningMode(), "user-controlled");
  });
  withEnv({ USER_WALLET_SIGNING_MODE: "server-custodial-psav" }, () => {
    assert.equal(getUserWalletSigningMode(), "server-custodial-psav");
  });
  withEnv({ USER_WALLET_SIGNING_MODE: "custodial-magic" }, () => {
    assert.throws(() => getUserWalletSigningMode(), StellarConfigurationError);
  });
});

test("signUserTransactionXdr in production or Mainnet fails closed without userSignatureAuthorization unless server-custodial-psav is set", async () => {
  const userKey = Keypair.random();
  const store = memoryStore({
    usr_1: { stellarPublicKey: userKey.publicKey(), embeddedWalletId: "wal_privy_1" },
  });
  const provider = fakePrivyProvider(userKey);
  const xdr = unsignedFor(userKey.publicKey());

  for (const envCase of [
    { NODE_ENV: "production", NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET", USER_WALLET_SIGNING_MODE: undefined },
    { NODE_ENV: "development", NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET", USER_WALLET_SIGNING_MODE: undefined },
    { NODE_ENV: "production", NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET", USER_WALLET_SIGNING_MODE: "user-controlled" },
    { NODE_ENV: "test", NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET", USER_WALLET_SIGNING_MODE: "user-controlled" },
  ]) {
    await withEnv(envCase, async () => {
      await assert.rejects(
        () => signUserTransactionXdr("usr_1", xdr, { userStore: store, provider }),
        UserSigningAuthorizationError,
      );
    });
  }
});

test("signUserTransactionXdr succeeds deterministically with valid userSignatureAuthorization or explicit server-custodial-psav mode", async () => {
  const userKey = Keypair.random();
  const store = memoryStore({
    usr_1: { stellarPublicKey: userKey.publicKey(), embeddedWalletId: "wal_privy_1" },
  });
  const provider = fakePrivyProvider(userKey);
  const xdr = unsignedFor(userKey.publicKey());

  await withEnv(
    { NODE_ENV: "production", NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET", USER_WALLET_SIGNING_MODE: "user-controlled" },
    async () => {
      const expectedHash = transactionHashHex(xdr);
      // Mismatched userId fails closed.
      await assert.rejects(
        () =>
          signUserTransactionXdr("usr_1", xdr, {
            userStore: store,
            provider,
            userSignatureAuthorization: {
              userId: "usr_other",
              authorizationToken: "privy-user-jwt-123",
              xdrHash: expectedHash,
            },
          }),
        UserSigningAuthorizationError,
      );

      // Mismatched xdrHash fails closed.
      await assert.rejects(
        () =>
          signUserTransactionXdr("usr_1", xdr, {
            userStore: store,
            provider,
            userSignatureAuthorization: {
              userId: "usr_1",
              authorizationToken: "privy-user-jwt-123",
              xdrHash: "0".repeat(64),
            },
          }),
        UserSigningAuthorizationError,
      );

      // Valid user authorization succeeds.
      const res = await signUserTransactionXdr("usr_1", xdr, {
        userStore: store,
        provider,
        userSignatureAuthorization: {
          userId: "usr_1",
          authorizationToken: "privy-user-jwt-123",
          xdrHash: expectedHash,
        },
      });
      assert.equal(res.publicKey, userKey.publicKey());
      assert.equal(transactionHashHex(res.signedXdr), expectedHash);
    },
  );

  // Explicit PSAV custodial opt-in allows server-side signing in production/Mainnet.
  await withEnv(
    { NODE_ENV: "production", NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET", USER_WALLET_SIGNING_MODE: "server-custodial-psav" },
    async () => {
      const expectedHash = transactionHashHex(xdr);
      const res = await signUserTransactionXdr("usr_1", xdr, { userStore: store, provider });
      assert.equal(res.publicKey, userKey.publicKey());
      assert.equal(transactionHashHex(res.signedXdr), expectedHash);
    },
  );
});

test("health and startup config validation surface role separation and production wallet errors cleanly", () => {
  const shared = Keypair.random().secret();
  withEnv(
    {
      NODE_ENV: "test",
      NEXT_PUBLIC_STELLAR_NETWORK: "TESTNET",
      TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: shared,
      TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: shared,
    },
    () => {
      assert.throws(() => validateStartupConfiguration(), PlatformRoleSeparationError);
      const status = getHealthStatus();
      assert.equal(status.status, "degraded");
      assert.equal(status.checks.platformRoles.ok, false);
    },
  );

  const release = Keypair.random();
  const resolver = Keypair.random();
  const platform = Keypair.random();
  withEnv(
    {
      NODE_ENV: "production",
      NEXT_PUBLIC_STELLAR_NETWORK: "MAINNET",
      TRUSTLESS_WORK_RELEASE_SIGNER_SECRET: release.secret(),
      TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: resolver.secret(),
      TRUSTLESS_WORK_PLATFORM_ADDRESS: platform.publicKey(),
      EMBEDDED_WALLET_PROVIDER: "privy",
      EMBEDDED_WALLET_APP_ID: "app_prod",
      EMBEDDED_WALLET_APP_SECRET: "secret_prod",
      USER_WALLET_SIGNING_MODE: "user-controlled",
    },
    () => {
      validateStartupConfiguration();
      const status = getHealthStatus();
      // Overall status also depends on every other production variable (#72);
      // this test only covers the role-separation and wallet checks.
      assert.equal(status.checks.platformRoles.ok, true);
      assert.equal(status.checks.embeddedWallet.ok, true);
      assert.equal(status.checks.embeddedWallet.signingMode, "user-controlled");
    },
  );
});
