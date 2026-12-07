import assert from "node:assert/strict";
import test from "node:test";
import {
  ADMIN_MFA_COOKIE_NAME,
  AdminMfaError,
  base32Decode,
  base32Encode,
  beginAdminMfaEnrollment,
  buildOtpAuthUrl,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotp,
  issueAdminMfaToken,
  verifyAdminMfaStepUp,
  verifyAdminMfaToken,
  verifyTotp,
  type AdminMfaDeps,
  type AdminMfaUserRow,
} from "../server/auth/admin-mfa.ts";
import { requireAdminMfa } from "../server/auth/admin-guard.ts";
import { SESSION_COOKIE_NAME, signSessionToken } from "../server/auth/session.ts";

const NOW = new Date("2026-12-06T12:00:00.000Z");
const TOTP_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

function createMfaHarness() {
  const audits: Array<Record<string, unknown>> = [];
  const user: AdminMfaUserRow = {
    id: "med_1",
    email: "med@example.com",
    role: "ADMIN_MEDIATOR",
    mfaSecret: null,
    mfaEnabledAt: null,
  };
  const deps: AdminMfaDeps = {
    now: () => NOW,
    db: {
      user: {
        findUnique: async ({ where }) => (where.id === user.id ? { ...user } : null),
        update: async ({ data }) => Object.assign(user, data),
      },
      auditEvent: { create: async ({ data }) => audits.push(data) },
    },
  };
  return { audits, user, deps };
}

test("TOTP generation matches RFC 6238 SHA-1 vectors and enforces the step window", () => {
  assert.equal(base32Encode(Buffer.from("12345678901234567890", "ascii")), TOTP_SECRET);
  assert.deepEqual(base32Decode(TOTP_SECRET), Buffer.from("12345678901234567890", "ascii"));
  for (const bytes of [Buffer.from([0]), Buffer.from("short", "utf8"), Buffer.from("twenty-byte-secret!!", "utf8")]) {
    assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  }
  assert.equal(generateTotp(TOTP_SECRET, 59_000, 30, 8), "94287082");
  assert.equal(generateTotp(TOTP_SECRET, 59_000), "287082");
  assert.equal(verifyTotp(TOTP_SECRET, "287082", 59_000), true);
  assert.equal(verifyTotp(TOTP_SECRET, generateTotp(TOTP_SECRET, 89_000), 59_000), true);
  assert.equal(verifyTotp(TOTP_SECRET, generateTotp(TOTP_SECRET, 149_000), 59_000), false);
  assert.equal(verifyTotp(TOTP_SECRET, "12345", 59_000), false);
  assert.equal(verifyTotp(TOTP_SECRET, "abcdef", 59_000), false);
});

test("MFA secrets are encrypted at rest and the otpauth URL is scoped to the admin account", () => {
  const encrypted = encryptMfaSecret("JBSWY3DPEHPK3PXP", "test-encryption-key");
  assert.notEqual(encrypted, "JBSWY3DPEHPK3PXP");
  assert.equal(decryptMfaSecret(encrypted, "test-encryption-key"), "JBSWY3DPEHPK3PXP");
  assert.throws(() => decryptMfaSecret(encrypted, "different-key"), AdminMfaError);

  const url = new URL(buildOtpAuthUrl({ secret: "JBSWY3DPEHPK3PXP", accountName: "med@example.com" }));
  assert.equal(url.protocol, "otpauth:");
  assert.equal(url.searchParams.get("secret"), "JBSWY3DPEHPK3PXP");
  assert.equal(url.searchParams.get("issuer"), "RentTrust");
});

test("admin MFA enrollment verifies a TOTP code before enabling step-up", async () => {
  const { audits, user, deps } = createMfaHarness();
  const enrollment = await beginAdminMfaEnrollment("med_1", deps);
  assert.match(enrollment.secret, /^[A-Z2-7]{32}$/);
  assert.match(enrollment.otpauthUrl, /^otpauth:\/\/totp\//);
  assert.notEqual(user.mfaSecret, enrollment.secret);
  assert.equal(decryptMfaSecret(user.mfaSecret!), enrollment.secret);

  await assert.rejects(() => verifyAdminMfaStepUp("med_1", "000000", deps), (error: unknown) => error instanceof AdminMfaError && error.status === 400);
  assert.equal(user.mfaEnabledAt, null);

  const code = generateTotp(enrollment.secret, NOW.getTime());
  const verified = await verifyAdminMfaStepUp("med_1", code, deps);
  assert.equal(verified.newlyEnabled, true);
  assert.equal(typeof user.mfaEnabledAt, "object");
  assert.equal(verifyAdminMfaToken(verified.token, "med_1", NOW.getTime()), true);
  assert.equal(verifyAdminMfaToken(verified.token, "med_2", NOW.getTime()), false);
  assert.equal(verifyAdminMfaToken(verified.token, "med_1", NOW.getTime() + verified.expiresInSeconds * 1000), false);

  assert.equal(audits[0]?.eventType, "ADMIN_MFA_ENROLLMENT_STARTED");
  assert.equal(audits[1]?.eventType, "ADMIN_MFA_ENABLED");
  assert.equal(JSON.stringify(audits).includes(enrollment.secret), false);

  const second = await verifyAdminMfaStepUp("med_1", generateTotp(enrollment.secret, NOW.getTime()), deps);
  assert.equal(second.newlyEnabled, false);
  assert.equal(audits[2]?.eventType, "ADMIN_MFA_VERIFIED");
});

test("requireAdminMfa rejects missing, cross-user, expired, and disabled step-up proofs", async () => {
  const { user } = createMfaHarness();
  user.mfaSecret = encryptMfaSecret(TOTP_SECRET);
  user.mfaEnabledAt = NOW;
  const guardDb = { user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "med_1" ? { ...user } : null) } };
  const request = (mfaToken?: string, cookieUser = "med_1") => new Request("http://localhost/api/admin/disputes/dep_1/resolve", {
    headers: {
      cookie: [
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(signSessionToken({ userId: cookieUser, email: "med@example.com", role: "ADMIN_MEDIATOR" }))}`,
        ...(mfaToken ? [`${ADMIN_MFA_COOKIE_NAME}=${encodeURIComponent(mfaToken)}`] : []),
      ].join("; "),
    },
  });

  assert.deepEqual((await requireAdminMfa(request(), { db: guardDb, now: () => NOW })).ok, false);
  assert.deepEqual((await requireAdminMfa(request(issueAdminMfaToken("med_2", NOW.getTime())), { db: guardDb, now: () => NOW })).ok, false);
  assert.deepEqual((await requireAdminMfa(request(issueAdminMfaToken("med_1", NOW.getTime(), 60)), { db: guardDb, now: () => new Date(NOW.getTime() + 61_000) })).ok, false);
  assert.equal((await requireAdminMfa(request(issueAdminMfaToken("med_1", NOW.getTime())), { db: guardDb, now: () => NOW })).ok, true);

  const disabled = { user: { findUnique: async () => ({ ...user, mfaEnabledAt: null }) } };
  assert.deepEqual((await requireAdminMfa(request(issueAdminMfaToken("med_1", NOW.getTime())), { db: disabled, now: () => NOW })).ok, false);
  assert.equal((await requireAdminMfa(request(), { db: guardDb, now: () => NOW })).ok, false);
});
