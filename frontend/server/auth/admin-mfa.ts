import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getSigningSecret, signHmacPayload, verifyHmacPayload } from "./session.ts";

export const ADMIN_MFA_COOKIE_NAME = "rt_admin_mfa";
export const ADMIN_MFA_STEP_UP_TTL_SECONDS = 10 * 60;
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
const TOTP_WINDOW_STEPS = 1;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export class AdminMfaError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "AdminMfaError";
    this.status = status;
  }
}

export function getAdminMfaErrorStatus(error: unknown): { status: number; message: string } {
  return error instanceof AdminMfaError
    ? { status: error.status, message: error.message }
    : { status: 500, message: "Internal server error." };
}

function getEncryptionKeyMaterial(): string {
  const configured = process.env.ADMIN_MFA_ENCRYPTION_KEY?.trim();
  return configured && !configured.startsWith("replace-with-") ? configured : getSigningSecret();
}

function getEncryptionKey(keyMaterial = getEncryptionKeyMaterial()): Buffer {
  return createHash("sha256").update(`renttrust:admin-mfa:v1:${keyMaterial}`).digest();
}

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input: string): Buffer {
  const normalized = input.toUpperCase().replace(/[\s-]/g, "").replace(/=+$/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new AdminMfaError("Invalid MFA secret.", 400);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateMfaSecret(): string {
  return base32Encode(randomBytes(20));
}

export function generateTotp(
  secret: string,
  nowMs: number = Date.now(),
  stepSeconds = TOTP_STEP_SECONDS,
  digits = TOTP_DIGITS,
): string {
  const counter = Math.floor(nowMs / 1000 / stepSeconds);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function verifyTotp(
  secret: string,
  code: string,
  nowMs: number = Date.now(),
  allowedStepDrift = TOTP_WINDOW_STEPS,
): boolean {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) return false;
  const currentStep = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  for (let drift = -allowedStepDrift; drift <= allowedStepDrift; drift++) {
    const step = currentStep + drift;
    if (step < 0) continue;
    const candidate = generateTotp(secret, step * TOTP_STEP_SECONDS * 1000);
    if (timingSafeEqual(Buffer.from(candidate, "utf8"), Buffer.from(normalized, "utf8"))) return true;
  }
  return false;
}

export function buildOtpAuthUrl(params: { secret: string; accountName: string; issuer?: string }): string {
  const issuer = params.issuer ?? "RentTrust";
  const label = `${issuer}:${params.accountName}`;
  const query = new URLSearchParams({ secret: params.secret, issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}

export function encryptMfaSecret(secret: string, keyMaterial = getEncryptionKeyMaterial()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(keyMaterial), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptMfaSecret(payload: string, keyMaterial = getEncryptionKeyMaterial()): string {
  const [version, ivEncoded, tagEncoded, ciphertextEncoded] = payload.split(".");
  if (version !== "v1" || !ivEncoded || !tagEncoded || !ciphertextEncoded) throw new AdminMfaError("Invalid MFA secret.", 400);
  try {
    const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(keyMaterial), Buffer.from(ivEncoded, "base64url"));
    decipher.setAuthTag(Buffer.from(tagEncoded, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertextEncoded, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new AdminMfaError("MFA secret cannot be decrypted. Re-enrollment is required.", 409);
  }
}

export interface AdminMfaTokenPayload {
  sub: string;
  type: "admin_mfa_step_up";
  exp: number;
}

export function issueAdminMfaToken(
  userId: string,
  nowMs: number = Date.now(),
  ttlSeconds = ADMIN_MFA_STEP_UP_TTL_SECONDS,
): string {
  return signHmacPayload({ sub: userId, type: "admin_mfa_step_up", exp: Math.floor(nowMs / 1000) + ttlSeconds });
}

export function verifyAdminMfaToken(token: string, userId: string, nowMs: number = Date.now()): boolean {
  const payload = verifyHmacPayload<Partial<AdminMfaTokenPayload>>(token);
  return Boolean(
    payload
      && payload.sub === userId
      && payload.type === "admin_mfa_step_up"
      && typeof payload.exp === "number"
      && payload.exp > Math.floor(nowMs / 1000),
  );
}

export function setAdminMfaStepUpCookie(response: Response, token: string): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.headers.append(
    "Set-Cookie",
    `${ADMIN_MFA_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${ADMIN_MFA_STEP_UP_TTL_SECONDS}${secure}`,
  );
}

export function clearAdminMfaStepUpCookie(response: Response): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.headers.append("Set-Cookie", `${ADMIN_MFA_COOKIE_NAME}=; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

export interface AdminMfaUserRow {
  id: string;
  email: string;
  role: string;
  mfaSecret?: string | null;
  mfaEnabledAt?: Date | string | null;
}

export interface AdminMfaDeps {
  db?: {
    user: {
      findUnique(args: { where: { id: string } }): Promise<AdminMfaUserRow | null>;
      update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<AdminMfaUserRow>;
    };
    auditEvent?: { create(args: { data: Record<string, unknown> }): Promise<unknown> };
  };
  now?: () => Date;
}

async function getDb(deps?: AdminMfaDeps): Promise<NonNullable<AdminMfaDeps["db"]>> {
  return deps?.db ?? ((await import("@/server/db")).prisma as unknown as NonNullable<AdminMfaDeps["db"]>);
}

async function getAdminUser(db: NonNullable<AdminMfaDeps["db"]>, userId: string): Promise<AdminMfaUserRow> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new AdminMfaError("Admin user not found.", 404);
  if (user.role !== "ADMIN_MEDIATOR") throw new AdminMfaError("Only ADMIN_MEDIATOR users can use admin MFA.", 403);
  return user;
}

export async function beginAdminMfaEnrollment(userId: string, deps?: AdminMfaDeps) {
  const db = await getDb(deps);
  const user = await getAdminUser(db, userId);
  if (user.mfaEnabledAt) throw new AdminMfaError("MFA is already enabled for this account.", 409);
  const secret = generateMfaSecret();
  await db.user.update({ where: { id: user.id }, data: { mfaSecret: encryptMfaSecret(secret), mfaEnabledAt: null } });
  await db.auditEvent?.create({
    data: { actorId: user.id, actorRole: "ADMIN_MEDIATOR", eventType: "ADMIN_MFA_ENROLLMENT_STARTED", metadata: { mfaPending: true } },
  });
  return {
    secret,
    otpauthUrl: buildOtpAuthUrl({ secret, accountName: user.email }),
    stepUpTtlSeconds: ADMIN_MFA_STEP_UP_TTL_SECONDS,
    instruction: "Scan the secret in your authenticator app, then submit a 6-digit code to enable MFA.",
  };
}

export async function verifyAdminMfaStepUp(userId: string, code: string, deps?: AdminMfaDeps) {
  const db = await getDb(deps);
  const user = await getAdminUser(db, userId);
  if (!user.mfaSecret) throw new AdminMfaError("MFA enrollment is required before this action.", 409);
  const now = deps?.now ? deps.now() : new Date();
  const secret = decryptMfaSecret(user.mfaSecret);
  if (!verifyTotp(secret, code, now.getTime())) throw new AdminMfaError("Invalid or expired MFA code.", 400);

  const newlyEnabled = !user.mfaEnabledAt;
  if (newlyEnabled) await db.user.update({ where: { id: user.id }, data: { mfaEnabledAt: now } });
  await db.auditEvent?.create({
    data: {
      actorId: user.id,
      actorRole: "ADMIN_MEDIATOR",
      eventType: newlyEnabled ? "ADMIN_MFA_ENABLED" : "ADMIN_MFA_VERIFIED",
      metadata: { method: "TOTP" },
    },
  });
  return {
    token: issueAdminMfaToken(user.id, now.getTime()),
    newlyEnabled,
    expiresInSeconds: ADMIN_MFA_STEP_UP_TTL_SECONDS,
  };
}
