import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { KYC_ENCRYPTION_KEY_ENV } from "./kyc-crypto.ts";

export const PAYMENT_INTENT_STATUSES = [
  "CREATED",
  "PENDING",
  "PROCESSING",
  "CONFIRMED",
  "FAILED",
  "EXPIRED",
  "REFUNDED",
] as const;

export type PaymentIntentStatus = (typeof PAYMENT_INTENT_STATUSES)[number];

export const TERMINAL_PAYMENT_INTENT_STATUSES: readonly PaymentIntentStatus[] = [
  "FAILED",
  "EXPIRED",
  "REFUNDED",
];

/**
 * Allowed state transitions for a fiat PaymentIntent lifecycle.
 * Terminal states (FAILED, EXPIRED, REFUNDED) have no outgoing transitions.
 */
export const PAYMENT_INTENT_TRANSITIONS: Record<
  PaymentIntentStatus,
  readonly PaymentIntentStatus[]
> = {
  CREATED: ["PENDING", "PROCESSING", "FAILED", "EXPIRED"],
  PENDING: ["PROCESSING", "CONFIRMED", "FAILED", "EXPIRED"],
  PROCESSING: ["CONFIRMED", "FAILED"],
  CONFIRMED: ["REFUNDED"],
  FAILED: [],
  EXPIRED: [],
  REFUNDED: [],
};

export class InvalidPaymentIntentTransitionError extends Error {
  readonly fromStatus: PaymentIntentStatus;
  readonly toStatus: PaymentIntentStatus;
  readonly allowedStatuses: readonly PaymentIntentStatus[];

  constructor(fromStatus: PaymentIntentStatus, toStatus: PaymentIntentStatus) {
    const allowedStatuses = PAYMENT_INTENT_TRANSITIONS[fromStatus];
    const allowedLabel =
      allowedStatuses.length > 0 ? allowedStatuses.join(", ") : "none (terminal)";
    super(
      `Invalid payment intent transition from ${fromStatus} to ${toStatus}. Allowed: ${allowedLabel}.`,
    );
    this.name = "InvalidPaymentIntentTransitionError";
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
    this.allowedStatuses = allowedStatuses;
  }
}

export function isTerminalPaymentIntentStatus(status: PaymentIntentStatus): boolean {
  return TERMINAL_PAYMENT_INTENT_STATUSES.includes(status);
}

export function getAllowedPaymentIntentTransitions(
  from: PaymentIntentStatus,
): readonly PaymentIntentStatus[] {
  return PAYMENT_INTENT_TRANSITIONS[from];
}

export function canTransitionPaymentIntentStatus(
  from: PaymentIntentStatus,
  to: PaymentIntentStatus,
): boolean {
  if (from === to) return false;
  return PAYMENT_INTENT_TRANSITIONS[from].includes(to);
}

export function assertPaymentIntentTransition(
  from: PaymentIntentStatus,
  to: PaymentIntentStatus,
): void {
  if (!canTransitionPaymentIntentStatus(from, to)) {
    throw new InvalidPaymentIntentTransitionError(from, to);
  }
}

export const PAYOUT_STATUSES = [
  "CREATED",
  "PENDING",
  "PROCESSING",
  "PAID",
  "FAILED",
  "RETURNED",
] as const;

export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const TERMINAL_PAYOUT_STATUSES: readonly PayoutStatus[] = ["FAILED", "RETURNED"];

/**
 * Allowed state transitions for an off-ramp Payout lifecycle.
 * Terminal states (FAILED, RETURNED) have no outgoing transitions.
 */
export const PAYOUT_TRANSITIONS: Record<PayoutStatus, readonly PayoutStatus[]> = {
  CREATED: ["PENDING", "PROCESSING", "FAILED"],
  PENDING: ["PROCESSING", "PAID", "FAILED"],
  PROCESSING: ["PAID", "FAILED", "RETURNED"],
  PAID: ["RETURNED"],
  FAILED: [],
  RETURNED: [],
};

export class InvalidPayoutTransitionError extends Error {
  readonly fromStatus: PayoutStatus;
  readonly toStatus: PayoutStatus;
  readonly allowedStatuses: readonly PayoutStatus[];

  constructor(fromStatus: PayoutStatus, toStatus: PayoutStatus) {
    const allowedStatuses = PAYOUT_TRANSITIONS[fromStatus];
    const allowedLabel =
      allowedStatuses.length > 0 ? allowedStatuses.join(", ") : "none (terminal)";
    super(`Invalid payout transition from ${fromStatus} to ${toStatus}. Allowed: ${allowedLabel}.`);
    this.name = "InvalidPayoutTransitionError";
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
    this.allowedStatuses = allowedStatuses;
  }
}

export function isTerminalPayoutStatus(status: PayoutStatus): boolean {
  return TERMINAL_PAYOUT_STATUSES.includes(status);
}

export function getAllowedPayoutTransitions(from: PayoutStatus): readonly PayoutStatus[] {
  return PAYOUT_TRANSITIONS[from];
}

export function canTransitionPayoutStatus(from: PayoutStatus, to: PayoutStatus): boolean {
  if (from === to) return false;
  return PAYOUT_TRANSITIONS[from].includes(to);
}

export function assertPayoutTransition(from: PayoutStatus, to: PayoutStatus): void {
  if (!canTransitionPayoutStatus(from, to)) {
    throw new InvalidPayoutTransitionError(from, to);
  }
}

const LEDGER_SCALE_DIGITS = 6;
const LEDGER_PRECISION_DIGITS = 18;
const LEDGER_SCALE = 1_000_000n;

export type LedgerAmountInput = number | string;

export type LedgerLineInput = {
  account: string;
  debit: LedgerAmountInput;
  credit: LedgerAmountInput;
  currency: string;
};

export class LedgerBalanceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerBalanceError";
  }
}

/**
 * Parses a decimal amount (up to 6 fractional digits, matching Decimal(18,6))
 * into exact non-negative integer micro-units without floating-point drift.
 */
export function toLedgerMicroUnits(value: LedgerAmountInput, fieldName = "amount"): bigint {
  let raw: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new LedgerBalanceError(`Ledger ${fieldName} must be a finite number.`);
    }
    if (Math.abs(value) > Number.MAX_SAFE_INTEGER / 1_000_000) {
      throw new LedgerBalanceError(
        `Ledger ${fieldName} is too large to be represented exactly as a number; pass a decimal string.`,
      );
    }
    // toFixed avoids exponent notation (1e-7) and float drift in String().
    raw = value.toFixed(LEDGER_SCALE_DIGITS);
  } else if (typeof value === "string") {
    raw = value.trim();
  } else {
    throw new LedgerBalanceError(`Ledger ${fieldName} must be a number or decimal string.`);
  }

  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    throw new LedgerBalanceError(`Ledger ${fieldName} has invalid decimal format: "${raw}".`);
  }

  const [, sign, wholePart, fracPart = ""] = match;
  if (sign === "-") {
    throw new LedgerBalanceError(`Ledger ${fieldName} must be non-negative.`);
  }
  if (fracPart.length > LEDGER_SCALE_DIGITS) {
    throw new LedgerBalanceError(
      `Ledger ${fieldName} exceeds maximum precision of ${LEDGER_SCALE_DIGITS} decimal places.`,
    );
  }

  if (wholePart.replace(/^0+(?=\d)/, "").length > LEDGER_PRECISION_DIGITS - LEDGER_SCALE_DIGITS) {
    throw new LedgerBalanceError(`Ledger ${fieldName} exceeds Decimal(18,6) maximum.`);
  }

  const paddedFrac = fracPart.padEnd(LEDGER_SCALE_DIGITS, "0");
  return BigInt(wholePart) * LEDGER_SCALE + BigInt(paddedFrac);
}

/**
 * Validates double-entry invariants for a ledger transaction batch:
 * each line must have non-negative debit/credit with strictly one side > 0,
 * and sum(debit) === sum(credit) in micro-units per currency.
 */
export function assertBalancedLedgerLines(lines: readonly LedgerLineInput[]): void {
  if (lines.length < 2) {
    throw new LedgerBalanceError("A balanced ledger transaction requires at least 2 lines.");
  }

  const totalsByCurrency = new Map<string, { debit: bigint; credit: bigint }>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const account = line.account.trim();
    if (!account) {
      throw new LedgerBalanceError(`Ledger line ${i} must specify a non-empty account.`);
    }

    const currency = line.currency.trim().toUpperCase();
    if (!currency) {
      throw new LedgerBalanceError(`Ledger line ${i} must specify a non-empty currency.`);
    }

    const debitMicro = toLedgerMicroUnits(line.debit, `line[${i}].debit`);
    const creditMicro = toLedgerMicroUnits(line.credit, `line[${i}].credit`);

    const hasDebit = debitMicro > 0n;
    const hasCredit = creditMicro > 0n;
    if (hasDebit === hasCredit) {
      throw new LedgerBalanceError(
        `Ledger line ${i} (${account}) must have strictly one side > 0 (got debit=${debitMicro}, credit=${creditMicro}).`,
      );
    }

    const current = totalsByCurrency.get(currency) ?? { debit: 0n, credit: 0n };
    totalsByCurrency.set(currency, {
      debit: current.debit + debitMicro,
      credit: current.credit + creditMicro,
    });
  }

  for (const [currency, totals] of totalsByCurrency.entries()) {
    if (totals.debit !== totals.credit || totals.debit <= 0n) {
      throw new LedgerBalanceError(
        `Unbalanced ledger entries for ${currency}: debit=${totals.debit} micro-units, credit=${totals.credit} micro-units.`,
      );
    }
  }
}

export const PAYOUT_ENCRYPTION_KEY_ENV = "PAYOUT_ENCRYPTION_KEY";
export const BENEFICIARY_ENCRYPTION_ALGORITHM = "aes-256-gcm";
export const BENEFICIARY_CIPHERTEXT_VERSION = "v1";

const BENEFICIARY_AAD = Buffer.from("renttrust:fiat:beneficiary-account:v1", "utf8");
const DEV_FALLBACK_PAYOUT_SECRET = "renttrust-dev-payout-encryption-key-change-me";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

const FORBIDDEN_EXACT_KEYS = new Set([
  "pan",
  "cardpan",
  "primaryaccountnumber",
  "cardnumber",
  "ccnumber",
  "creditcard",
  "creditcardnumber",
  "debitcard",
  "debitcardnumber",
  "cvv",
  "cvv2",
  "cvc",
  "cvc2",
  "cid",
  "cardverificationvalue",
  "cardverificationcode",
  "securitycode",
  "pin",
  "pinblock",
  "track1",
  "track2",
  "trackdata",
]);

const FORBIDDEN_SUFFIXES = [
  "cvv",
  "cvv2",
  "cvc",
  "cvc2",
  "cardnumber",
  "primaryaccountnumber",
  "securitycode",
];

export type BeneficiaryAccountData = {
  iban?: string;
  accountNumber?: string;
  bankCode?: string;
  bankName?: string;
  routingNumber?: string;
  sinpePhone?: string;
  taxId?: string;
  accountHolderId?: string;
  [key: string]: unknown;
};

export class BeneficiaryCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BeneficiaryCryptoError";
  }
}

export class ForbiddenBeneficiaryFieldError extends BeneficiaryCryptoError {
  readonly forbiddenKey: string;
  readonly fieldPath: string;

  constructor(forbiddenKey: string, fieldPath: string) {
    super(`Forbidden payment card field "${fieldPath}" cannot be stored in Beneficiary data.`);
    this.name = "ForbiddenBeneficiaryFieldError";
    this.forbiddenKey = forbiddenKey;
    this.fieldPath = fieldPath;
  }
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  return value.startsWith("replace-with-") || value.includes("placeholder");
}

function parseKeyMaterial(raw: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");

  const base64 = Buffer.from(raw, "base64");
  if (
    base64.length === KEY_BYTES &&
    base64.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")
  ) {
    return base64;
  }

  return createHash("sha256").update(raw, "utf8").digest();
}

/**
 * Loads the AES-256-GCM key for Beneficiary account encryption.
 * Prefers `PAYOUT_ENCRYPTION_KEY`, falls back to `KYC_ENCRYPTION_KEY`, and fails closed in production.
 */
export function getPayoutEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const payoutRaw = env[PAYOUT_ENCRYPTION_KEY_ENV]?.trim();
  const kycRaw = env[KYC_ENCRYPTION_KEY_ENV]?.trim();
  const chosen = !isPlaceholder(payoutRaw)
    ? payoutRaw
    : !isPlaceholder(kycRaw)
      ? kycRaw
      : undefined;

  if (!chosen) {
    if (env.NODE_ENV === "production") {
      throw new BeneficiaryCryptoError(
        `${PAYOUT_ENCRYPTION_KEY_ENV} or ${KYC_ENCRYPTION_KEY_ENV} environment variable is required in production.`,
      );
    }
    return createHash("sha256").update(DEV_FALLBACK_PAYOUT_SECRET, "utf8").digest();
  }

  const key = parseKeyMaterial(chosen);
  if (key.length !== KEY_BYTES) {
    throw new BeneficiaryCryptoError("Beneficiary encryption key must resolve to 32 bytes.");
  }
  return key;
}

function isForbiddenCardKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (FORBIDDEN_EXACT_KEYS.has(normalized)) return true;
  return FORBIDDEN_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

/** Recursively rejects PCI-DSS cardholder fields (PAN, CVV, CVC, tracks, PIN). */
export function assertNoForbiddenPaymentCardFields(value: unknown, path = ""): void {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoForbiddenPaymentCardFields(value[i], `${path}[${i}]`);
    }
    return;
  }

  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const nextPath = path ? `${path}.${key}` : key;
      if (isForbiddenCardKey(key)) {
        throw new ForbiddenBeneficiaryFieldError(key, nextPath);
      }
      assertNoForbiddenPaymentCardFields(nested, nextPath);
    }
  }
}

export function maskBeneficiaryAccount(accountIdentifier: string): string {
  const compact = accountIdentifier.trim().replace(/[\s-]+/g, "");
  if (!compact) {
    throw new BeneficiaryCryptoError("Account identifier cannot be empty.");
  }
  if (compact.length < 4) return "****";
  return `****${compact.slice(-4)}`;
}

export function extractBeneficiaryAccountMask(data: BeneficiaryAccountData): string {
  const candidates = [data.iban, data.accountNumber, data.sinpePhone];
  const primary = candidates.find(
    (candidate): candidate is string =>
      typeof candidate === "string" && candidate.trim().length > 0,
  );
  if (!primary) {
    throw new BeneficiaryCryptoError(
      "Beneficiary account data must include a non-empty iban, accountNumber, or sinpePhone.",
    );
  }
  return maskBeneficiaryAccount(primary);
}

/** Encrypts structured bank/SINPE beneficiary account details with AES-256-GCM. */
export function encryptBeneficiaryAccountData(
  data: BeneficiaryAccountData,
  key: Buffer = getPayoutEncryptionKey(),
): string {
  if (key.length !== KEY_BYTES) {
    throw new BeneficiaryCryptoError("Beneficiary encryption key must be 32 bytes.");
  }
  assertNoForbiddenPaymentCardFields(data);
  extractBeneficiaryAccountMask(data);

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(BENEFICIARY_ENCRYPTION_ALGORITHM, key, iv, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(BENEFICIARY_AAD);
  const plaintext = JSON.stringify(data);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    BENEFICIARY_CIPHERTEXT_VERSION,
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

/** Decrypts and verifies authenticated AES-256-GCM beneficiary account data. */
export function decryptBeneficiaryAccountData(
  payload: string,
  key: Buffer = getPayoutEncryptionKey(),
): BeneficiaryAccountData {
  if (key.length !== KEY_BYTES) {
    throw new BeneficiaryCryptoError("Beneficiary encryption key must be 32 bytes.");
  }
  const [version, ivEncoded, tagEncoded, ciphertextEncoded, extra] = payload.split(".");
  if (
    version !== BENEFICIARY_CIPHERTEXT_VERSION ||
    !ivEncoded ||
    !tagEncoded ||
    !ciphertextEncoded ||
    extra !== undefined
  ) {
    throw new BeneficiaryCryptoError("Unsupported or malformed beneficiary ciphertext.");
  }

  try {
    const iv = Buffer.from(ivEncoded, "base64url");
    const tag = Buffer.from(tagEncoded, "base64url");
    const ciphertext = Buffer.from(ciphertextEncoded, "base64url");
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || ciphertext.length === 0) {
      throw new BeneficiaryCryptoError("Unsupported or malformed beneficiary ciphertext.");
    }

    const decipher = createDecipheriv(BENEFICIARY_ENCRYPTION_ALGORITHM, key, iv, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(BENEFICIARY_AAD);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
      "utf8",
    );
    const parsed = JSON.parse(plaintext) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new BeneficiaryCryptoError("Decrypted beneficiary payload must be a JSON object.");
    }
    assertNoForbiddenPaymentCardFields(parsed);
    return parsed as BeneficiaryAccountData;
  } catch (error) {
    if (error instanceof BeneficiaryCryptoError) throw error;
    throw new BeneficiaryCryptoError("Beneficiary ciphertext failed authentication.");
  }
}
