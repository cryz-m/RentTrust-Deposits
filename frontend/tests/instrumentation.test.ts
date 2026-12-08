import assert from "node:assert/strict";
import test from "node:test";
import { register } from "../instrumentation.ts";

function withProcessState<T>(fn: (exits: number[]) => Promise<T>): Promise<T> {
  const saved = { env: { ...process.env }, exit: process.exit, write: process.stderr.write };
  const exits: number[] = [];
  process.exit = ((code?: number) => {
    exits.push(code ?? 0);
  }) as typeof process.exit;
  process.stderr.write = (() => true) as typeof process.stderr.write;
  return fn(exits).finally(() => {
    process.exit = saved.exit;
    process.stderr.write = saved.write;
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, saved.env);
  });
}

test("register() exits with code 1 when the production configuration is invalid", async () => {
  await withProcessState(async (exits) => {
    process.env.NEXT_RUNTIME = "nodejs";
    Object.assign(process.env, { NODE_ENV: "production" });
    process.env.APP_ENV = "production";
    delete process.env.SESSION_SECRET;
    await register();
    assert.deepEqual(exits, [1]);
  });
});

test("register() does nothing outside the nodejs runtime", async () => {
  await withProcessState(async (exits) => {
    process.env.NEXT_RUNTIME = "edge";
    Object.assign(process.env, { NODE_ENV: "production" });
    await register();
    assert.deepEqual(exits, []);
  });
});

test("register() does not exit for a non-production, TESTNET configuration", async () => {
  await withProcessState(async (exits) => {
    process.env.NEXT_RUNTIME = "nodejs";
    Object.assign(process.env, { NODE_ENV: "development" });
    delete process.env.APP_ENV;
    delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
    await register();
    assert.deepEqual(exits, []);
  });
});
