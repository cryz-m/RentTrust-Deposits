import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

export type WebhookSecretEncoding = "utf8" | "hex" | "base64";

export type WebhookSignatureConfig = {
  secret: string;
  secretEncoding?: WebhookSecretEncoding;
  toleranceSeconds?: number;
};

export type VerifyWebhookSignatureInput = {
  provider: string;
  rawBody: string | Buffer;
  signatureHeader: string | null | undefined;
  secret?: string;
  secretEncoding?: WebhookSecretEncoding;
  toleranceSeconds?: number;
  nowMs?: number;
  env?: NodeJS.ProcessEnv;
  providerConfigs?: Record<string, WebhookSignatureConfig>;
};

export type VerifyWebhookSignatureResult =
  | { valid: true; format: "timestamped" | "prefixed-hex" | "hex" | "base64" }
  | { valid: false; reason: string };

function decodeSecret(secret: string, encoding: WebhookSecretEncoding = "utf8"): Buffer {
  if (encoding === "hex") return Buffer.from(secret, "hex");
  if (encoding === "base64") return Buffer.from(secret, "base64");
  return Buffer.from(secret, "utf8");
}

function timingSafeMatch(a: Buffer, b: Buffer): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Resolves the webhook HMAC secret for a provider from explicit config or environment variables.
 * Checks `PAYMENT_WEBHOOK_SECRET_<PROVIDER>` (uppercased, non-alphanumerics as `_`), then `PAYMENT_WEBHOOK_SECRET`.
 */
export function resolveWebhookSecretConfig(
  provider: string,
  env: NodeJS.ProcessEnv = process.env,
  providerConfigs?: Record<string, WebhookSignatureConfig>,
): WebhookSignatureConfig | null {
  const normalized = provider.trim().toLowerCase();
  if (!normalized) return null;

  const configured = providerConfigs?.[normalized] ?? providerConfigs?.[provider];
  if (configured?.secret.trim()) {
    return {
      secret: configured.secret.trim(),
      secretEncoding: configured.secretEncoding ?? "utf8",
      toleranceSeconds: configured.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
    };
  }

  const envSuffix = normalized.replace(/[^a-z0-9]+/g, "_").toUpperCase();
  const providerSpecific = env[`PAYMENT_WEBHOOK_SECRET_${envSuffix}`]?.trim();
  const globalSecret = env.PAYMENT_WEBHOOK_SECRET?.trim();
  const chosen = providerSpecific || globalSecret;
  if (!chosen || chosen.startsWith("replace-with-")) return null;

  return {
    secret: chosen,
    secretEncoding: "utf8",
    toleranceSeconds: DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
  };
}

/** Signs a raw webhook payload using HMAC-SHA256 (`t=...,v1=...`, raw hex, or base64). */
export function signWebhookPayload(options: {
  rawBody: string | Buffer;
  secret: string;
  secretEncoding?: WebhookSecretEncoding;
  timestampSeconds?: number;
  format?: "timestamped" | "hex" | "base64";
}): string {
  const key = decodeSecret(options.secret, options.secretEncoding);
  const rawBuf = Buffer.isBuffer(options.rawBody)
    ? options.rawBody
    : Buffer.from(options.rawBody, "utf8");
  const format = options.format ?? "timestamped";

  if (format === "hex") {
    return createHmac("sha256", key).update(rawBuf).digest("hex");
  }
  if (format === "base64") {
    return createHmac("sha256", key).update(rawBuf).digest("base64");
  }

  const ts = options.timestampSeconds ?? Math.floor(Date.now() / 1000);
  const signedPayload = Buffer.concat([Buffer.from(`${ts}.`, "utf8"), rawBuf]);
  const sig = createHmac("sha256", key).update(signedPayload).digest("hex");
  return `t=${ts},v1=${sig}`;
}

/**
 * Verifies an HMAC-SHA256 webhook signature over the exact raw request body using `crypto.timingSafeEqual`.
 * Supports `t=...,v1=...` timestamped headers, `sha256=<hex>` / `v1=<hex>`, plain hex, and base64 digests.
 */
export function verifyWebhookSignature(
  input: VerifyWebhookSignatureInput,
): VerifyWebhookSignatureResult {
  const header = input.signatureHeader?.trim();
  if (!header) {
    return { valid: false, reason: "Missing webhook signature header." };
  }

  const config = input.secret
    ? {
        secret: input.secret,
        secretEncoding: input.secretEncoding ?? "utf8",
        toleranceSeconds: input.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
      }
    : resolveWebhookSecretConfig(input.provider, input.env, input.providerConfigs);

  if (!config?.secret) {
    return { valid: false, reason: "Webhook secret is not configured for provider." };
  }

  const key = decodeSecret(config.secret, config.secretEncoding);
  if (key.length === 0) {
    return { valid: false, reason: "Webhook secret is empty." };
  }

  const rawBuf = Buffer.isBuffer(input.rawBody)
    ? input.rawBody
    : Buffer.from(input.rawBody, "utf8");

  // 1. Timestamped `t=<unix>,v1=<hex>` format (supports multiple v1 entries for secret rotation)
  if (header.includes("t=") && header.includes("v1=")) {
    const parts = header
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    let timestampRaw: string | null = null;
    const v1Candidates: string[] = [];

    for (const part of parts) {
      const eq = part.indexOf("=");
      if (eq <= 0) continue;
      const k = part.slice(0, eq).trim();
      const v = part.slice(eq + 1).trim();
      if (k === "t") timestampRaw = v;
      if (k === "v1" && v) v1Candidates.push(v.toLowerCase());
    }

    if (!timestampRaw || !/^\d+$/.test(timestampRaw) || v1Candidates.length === 0) {
      return { valid: false, reason: "Malformed timestamped webhook signature." };
    }

    const timestampSec = Number.parseInt(timestampRaw, 10);
    const tolerance = input.toleranceSeconds ?? config.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS;
    if (tolerance > 0) {
      const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
      if (Math.abs(nowSec - timestampSec) > tolerance) {
        return { valid: false, reason: "Webhook signature timestamp is outside tolerance window." };
      }
    }

    const signedPayload = Buffer.concat([Buffer.from(`${timestampRaw}.`, "utf8"), rawBuf]);
    const expectedHex = createHmac("sha256", key).update(signedPayload).digest("hex");
    const expectedBuf = Buffer.from(expectedHex, "utf8");

    for (const candidate of v1Candidates) {
      if (!/^[0-9a-f]{64}$/.test(candidate)) continue;
      if (timingSafeMatch(Buffer.from(candidate, "utf8"), expectedBuf)) {
        return { valid: true, format: "timestamped" };
      }
    }
    return { valid: false, reason: "Webhook signature mismatch." };
  }

  // 2. Prefixed hex (`sha256=<hex>` or `v1=<hex>`)
  const prefixed = /^(?:sha256|v1)=([0-9a-f]+)$/i.exec(header);
  if (prefixed) {
    const candidateHex = prefixed[1].toLowerCase();
    const expectedHex = createHmac("sha256", key).update(rawBuf).digest("hex");
    if (
      /^[0-9a-f]{64}$/.test(candidateHex) &&
      timingSafeMatch(Buffer.from(candidateHex, "utf8"), Buffer.from(expectedHex, "utf8"))
    ) {
      return { valid: true, format: "prefixed-hex" };
    }
    return { valid: false, reason: "Webhook signature mismatch." };
  }

  // 3. Plain 64-char hex digest
  if (/^[0-9a-f]{64}$/i.test(header)) {
    const candidateHex = header.toLowerCase();
    const expectedHex = createHmac("sha256", key).update(rawBuf).digest("hex");
    if (timingSafeMatch(Buffer.from(candidateHex, "utf8"), Buffer.from(expectedHex, "utf8"))) {
      return { valid: true, format: "hex" };
    }
    return { valid: false, reason: "Webhook signature mismatch." };
  }

  // 4. Base64 digest
  const expectedDigest = createHmac("sha256", key).update(rawBuf).digest();
  const decoded = Buffer.from(header, "base64");
  if (
    decoded.length === expectedDigest.length &&
    decoded.toString("base64").replace(/=+$/, "") === header.replace(/=+$/, "") &&
    timingSafeMatch(decoded, expectedDigest)
  ) {
    return { valid: true, format: "base64" };
  }

  return { valid: false, reason: "Webhook signature mismatch." };
}
