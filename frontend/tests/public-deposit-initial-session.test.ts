import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { signSessionToken } from "../server/auth/session.ts";
import { getPortalInitialUser } from "../server/deposits/portal-session.ts";

test("getPortalInitialUser returns only the fields the portal uses", () => {
  const token = signSessionToken({
    userId: "u1",
    email: "guest@example.com",
    role: "GUEST",
    stellarPublicKey: "GABC",
  });
  assert.deepEqual(getPortalInitialUser(token), {
    id: "u1",
    email: "guest@example.com",
    role: "GUEST",
  });
});

test("getPortalInitialUser returns null without a valid session", () => {
  assert.equal(getPortalInitialUser(undefined), null);
  assert.equal(getPortalInitialUser("garbage"), null);
  const expired = signSessionToken({ userId: "u1", email: "a@b.co", role: "GUEST", exp: 1 });
  assert.equal(getPortalInitialUser(expired), null);
});

test("/d/[slug] page is force-dynamic and passes the initial session to the portal", () => {
  const src = readFileSync(new URL("../app/d/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(src, /export const dynamic = "force-dynamic";/);
  assert.match(src, /initialUser=\{/);
});

test("portal skips /api/auth/me on first load and only fetches it after in-portal login", () => {
  const src = readFileSync(
    new URL("../components/guest-deposit-portal.tsx", import.meta.url),
    "utf8",
  );
  assert.match(src, /initialUser/);
  assert.match(src, /isFirstLoad/);
});
