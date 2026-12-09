import {
  computePolicySettlement,
  FX_SETTLEMENT_NOTICE,
  type PolicyPaymentMethod,
} from "./fee-policy.ts";

export const CURRENT_TERMS_VERSION = "2026-12-cr-v2";
export const CURRENT_PRIVACY_VERSION = "2026-12-cr-v2";
export const DEFAULT_CONSENT_SCOPE = "GUEST_DEPOSIT_ONBOARDING";
export const PRIVACY_EFFECTIVE_DATE = "2026-12-08";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Browser- and Node-safe deterministic SHA-256 hex digest (UTF-8). */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h, (word) => word.toString(16).padStart(8, "0")).join("");
}

export const CANONICAL_TERMS_V2_TEXT = [
  `RENTTRUST DEPOSITS — TÉRMINOS Y CONDICIONES DEL DEPÓSITO DE GARANTÍA (COSTA RICA)`,
  `Versión: ${CURRENT_TERMS_VERSION}`,
  ``,
  `1. IDENTIDAD DEL OPERADOR Y ALCANCE`,
  `Nombre comercial: RentTrust Deposits. Razón social: [PENDIENTE DE CONFIRMACIÓN]. Cédula jurídica: [PENDIENTE DE CONFIRMACIÓN]. Domicilio físico en Costa Rica: [PENDIENTE DE CONFIRMACIÓN]. Correo de privacidad/DPO: [PENDIENTE DE CONFIRMACIÓN].`,
  `La plataforma facilita la custodia temporal y devolución automatizada de depósitos de garantía para alojamientos temporales en Costa Rica.`,
  ``,
  `2. NATURALEZA DEL HOSPEDAJE TEMPORAL (LEY N.º 7527)`,
  `El depósito corresponde exclusivamente a una estadía de hospedaje turístico o alojamiento temporal con fechas definidas de ingreso y salida, excluido del régimen de arrendamiento de vivienda ordinaria conforme a la Ley N.º 7527.`,
  ``,
  `3. TRANSPARENCIA Y DERECHO DE RETRACTO (LEY N.º 7472 · MEIC)`,
  `Conforme a la Ley N.º 7472, el huésped conoce de previo el monto exacto, moneda, conceptos cubiertos, ventana de revisión y comisiones aplicables. En contrataciones a distancia, cuando resulte aplicable conforme al artículo 40 de la Ley N.º 7472, el consumidor conserva los derechos de información veraz y retracto/desistimiento antes de la ejecución efectiva del hospedaje o según la política informada previamente. Cancelaciones antes del check-in: el depósito es reembolsable si el huésped cancela con 48 horas o más de anticipación, o si cancela el anfitrión; si el huésped cancela con menos de 48 horas, no es reembolsable y se retiene a favor del anfitrión (sujeto a 13% de IVA).`,
  ``,
  `4. MONEDA, RED Y ESTRUCTURA DE COMISIONES`,
  `Los depósitos en escrow se resguardan en USDC sobre la red Stellar mediante contratos inteligentes Trustless Work (single-release). Al momento de la liberación o liquidación se descuentan on-chain la comisión de plataforma informada en la operación (cuando aplique) y la comisión de protocolo Trustless Work (0.3%). Los rieles locales de pago/conversión (como SINPE Móvil o tarjeta) informan su detalle antes de confirmar.`,
  ``,
  `5. SEPARACIÓN FISCAL Y CUSTODIA (MINISTERIO DE HACIENDA)`,
  `Garantía en custodia (no sujeta / fuera del hecho generador del IVA mientras sea reembolsable): los fondos depositados permanecen en resguardo temporal como garantía reembolsable y no constituyen contraprestación, ingreso gravable ni pago por servicios de hospedaje mientras se mantengan en custodia o sean devueltos al huésped. Ante una retención por consumo extra o renta/estadía pendiente, el alojamiento debe emitir el comprobante electrónico correspondiente con IVA del 13%; cuando corresponda a indemnización o reposición por daños físicos o llaves/accesos, debe verificar con su asesor fiscal la emisión de comprobantes aplicables.`,
  ``,
  `6. EVIDENCIA, RECLAMOS Y DISPUTAS`,
  `El huésped dispone de una ventana de evidencia de llegada para documentar el estado inicial del inmueble. Tras el check-out, si el anfitrión no presenta un reclamo documentado dentro de la ventana de revisión acordada, el depósito se libera automáticamente. Si el anfitrión propone un reclamo con evidencia, el huésped cuenta con 48 horas para aceptarlo u objetarlo; en caso de objeción o vencimiento sin respuesta, el caso escala a mediación administrativa (ADMIN_MEDIATOR), quien resuelve con base en la evidencia documental.`,
  ``,
  `7. PLAZOS DE CONSERVACIÓN Y RETENCIÓN`,
  `Los registros del depósito, consentimiento electrónico y eventos de auditoría se conservan durante la estadía, la ventana de revisión o disputa y los plazos legales y tributarios aplicables en Costa Rica. Los datos de verificación KYC cifrados se conservan por un plazo base de 365 días (salvo retención legal o disputa activa), tras lo cual se eliminan o anonimizan.`,
  ``,
  `8. CONSENTIMIENTO ELECTRÓNICO Y PROTECCIÓN DE DATOS (LEY N.º 8968 · PRODHAB)`,
  `Al aceptar estos términos, el sistema registra versión, hash SHA-256 de Términos y Aviso de Privacidad, alcance del consentimiento, fecha y hora UTC del servidor, dirección IP, agente de usuario, identificador de usuario/sesión, marca de verificación OTP y método de aceptación. El tratamiento de datos se rige por el Aviso de Privacidad vigente (/legal/privacy) conforme a la Ley N.º 8968.`,
].join("\n");

export const CANONICAL_TERMS_V2_SUMMARY =
  "Términos v2 (Costa Rica): custodia de garantía exenta de IVA en USDC/Stellar (Trustless Work 0.3% + comisión de plataforma informada), transparencia y retracto Ley 7472, exclusión Ley 7527, evidencia y mediación en 48h, plazos de retención y consentimiento auditable Ley 8968.";

export const CANONICAL_PRIVACY_V2_TEXT = [
  `RENTTRUST DEPOSITS — AVISO DE PRIVACIDAD (COSTA RICA · LEY N.º 8968)`,
  `Versión: ${CURRENT_PRIVACY_VERSION} · Vigencia: ${PRIVACY_EFFECTIVE_DATE}`,
  `Responsable: RentTrust Deposits. Razón social, cédula jurídica, domicilio físico en Costa Rica y correo oficial de privacidad/DPO: [PENDIENTE DE CONFIRMACIÓN].`,
  `Datos tratados: identificación y contacto, reservas y depósitos, evidencia fotográfica/documental, direcciones públicas y hashes de Stellar/Trustless Work, autenticación/seguridad (OTP, sesión, IP, agente de usuario) y registros de consentimiento electrónico.`,
  `Finalidades: operar depósitos de garantía, autenticar acceso por OTP/Google, gestionar evidencia y mediación de disputas, prevenir fraude y cumplir obligaciones legales y contables. No vendemos datos personales.`,
  `Conservación: datos de depósito y auditoría durante la operación y plazos legales aplicables; KYC cifrado con retención base de 365 días salvo retención legal; registros de seguridad por plazo limitado.`,
  `Derechos ARCO y PRODHAB: acceso, rectificación, cancelación, oposición y revocatoria del consentimiento conforme a la Ley N.º 8968.`,
].join("\n");

export const CURRENT_TERMS_HASH = sha256Hex(CANONICAL_TERMS_V2_TEXT);
export const CURRENT_PRIVACY_HASH = sha256Hex(CANONICAL_PRIVACY_V2_TEXT);

export type ConsentMethod = "PUBLIC_DEPOSIT_FORM" | "OTP_VERIFIED_PORTAL" | "ADMIN_ASSISTED";

export const CLAIM_CATEGORIES = ["DAMAGE", "KEYS", "EXTRA_CONSUMPTION", "UNPAID_RENT"] as const;
export type ClaimCategory = (typeof CLAIM_CATEGORIES)[number];

export const CLAIM_CATEGORY_LABELS: Record<ClaimCategory, string> = {
  DAMAGE: "Daños físicos",
  KEYS: "Reposición de llaves / accesos",
  EXTRA_CONSUMPTION: "Consumo extra",
  UNPAID_RENT: "Renta o estadía pendiente",
};

export const CUSTODY_NON_SUBJECT_LABEL =
  "Garantía en custodia (no sujeta / fuera del hecho generador del IVA mientras sea reembolsable)";

export function isClaimCategory(value: unknown): value is ClaimCategory {
  return typeof value === "string" && (CLAIM_CATEGORIES as readonly string[]).includes(value);
}

export function getClaimCategoryLabel(category: ClaimCategory): string {
  return CLAIM_CATEGORY_LABELS[category];
}

export function parseClaimCategory(reason: string, fallback: ClaimCategory = "DAMAGE"): ClaimCategory {
  const match = /^\[([A-Z_]+)\]/.exec(reason.trim());
  const candidate = match?.[1];
  return isClaimCategory(candidate) ? candidate : fallback;
}

export function resolveClaimCategory(claim?: { category?: unknown; reason?: string | null } | null): ClaimCategory {
  if (!claim) return "DAMAGE";
  if (isClaimCategory(claim.category)) return claim.category;
  return parseClaimCategory(claim.reason ?? "", "DAMAGE");
}

export interface ConsentRecord {
  termsVersion: string;
  termsHash: string;
  privacyVersion: string;
  privacyHash: string;
  consentScope: string;
  acceptedAt: string;
  ipAddress: string;
  userAgent: string;
  userId: string | null;
  sessionId: string | null;
  otpVerifiedAt: string | null;
  method: ConsentMethod | string;
}

export interface CanonicalLegalMetadata {
  termsVersion: string;
  termsHash: string;
  termsSummary: string;
  privacyVersion: string;
  privacyHash: string;
  consentScope: string;
}

export function getCanonicalLegalMetadata(): CanonicalLegalMetadata {
  return {
    termsVersion: CURRENT_TERMS_VERSION,
    termsHash: CURRENT_TERMS_HASH,
    termsSummary: CANONICAL_TERMS_V2_SUMMARY,
    privacyVersion: CURRENT_PRIVACY_VERSION,
    privacyHash: CURRENT_PRIVACY_HASH,
    consentScope: DEFAULT_CONSENT_SCOPE,
  };
}

export interface ValidatedConsentVersionPayload {
  termsVersion: string;
  termsHash: string;
  privacyVersion: string;
  privacyHash: string;
  consentScope: string;
}

export function validateConsentVersionPayload(
  raw: unknown,
): { ok: true; data: ValidatedConsentVersionPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Invalid consent payload." };
  }
  const b = raw as Record<string, unknown>;

  if (b.acceptedPrivacy !== undefined && b.acceptedPrivacy !== true) {
    return { ok: false, error: "You must accept the privacy notice." };
  }

  if (b.termsVersion !== undefined) {
    if (typeof b.termsVersion !== "string" || b.termsVersion.trim() !== CURRENT_TERMS_VERSION) {
      return { ok: false, error: "Terms version mismatch. Please reload and accept the latest terms." };
    }
  }
  if (b.termsHash !== undefined) {
    if (typeof b.termsHash !== "string" || b.termsHash.trim().toLowerCase() !== CURRENT_TERMS_HASH) {
      return { ok: false, error: "Terms hash mismatch. Please reload and accept the latest terms." };
    }
  }
  if (b.privacyVersion !== undefined) {
    if (typeof b.privacyVersion !== "string" || b.privacyVersion.trim() !== CURRENT_PRIVACY_VERSION) {
      return { ok: false, error: "Privacy notice version mismatch. Please reload and accept the latest privacy notice." };
    }
  }
  if (b.privacyHash !== undefined) {
    if (typeof b.privacyHash !== "string" || b.privacyHash.trim().toLowerCase() !== CURRENT_PRIVACY_HASH) {
      return { ok: false, error: "Privacy notice hash mismatch. Please reload and accept the latest privacy notice." };
    }
  }

  let consentScope = DEFAULT_CONSENT_SCOPE;
  if (b.consentScope !== undefined) {
    if (typeof b.consentScope !== "string" || b.consentScope.trim().length === 0 || b.consentScope.trim().length > 128) {
      return { ok: false, error: "Invalid consent scope." };
    }
    consentScope = b.consentScope.trim();
  }

  return {
    ok: true,
    data: {
      termsVersion: CURRENT_TERMS_VERSION,
      termsHash: CURRENT_TERMS_HASH,
      privacyVersion: CURRENT_PRIVACY_VERSION,
      privacyHash: CURRENT_PRIVACY_HASH,
      consentScope,
    },
  };
}

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_RE = /^[0-9a-fA-F:]{2,45}$/;

function normalizeIpCandidate(rawCandidate: string): string | null {
  let candidate = rawCandidate.trim();
  if (!candidate || candidate.length > 128 || /\s/.test(candidate)) return null;
  if (candidate.startsWith("[") && candidate.includes("]")) {
    candidate = candidate.slice(1, candidate.indexOf("]"));
  } else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(candidate)) {
    candidate = candidate.slice(0, candidate.lastIndexOf(":"));
  }
  if (IPV4_RE.test(candidate)) return candidate;
  if (candidate.includes(":") && IPV6_RE.test(candidate)) return candidate.toLowerCase();
  return null;
}

/**
 * Extracts client IP from trusted proxy headers in precedence order,
 * ignoring malformed or non-IP values.
 */
export function extractTrustedClientIp(headers: Pick<Headers, "get">): string {
  const singleHeaders = ["cf-connecting-ip", "x-real-ip"];
  const listHeaders = ["x-vercel-forwarded-for", "x-forwarded-for"];

  const cfIp = headers.get(singleHeaders[0]);
  if (cfIp) {
    const parsed = normalizeIpCandidate(cfIp);
    if (parsed) return parsed;
  }

  for (const name of listHeaders) {
    const headerVal = headers.get(name);
    if (!headerVal) continue;
    for (const part of headerVal.split(",")) {
      const parsed = normalizeIpCandidate(part);
      if (parsed) return parsed;
    }
  }

  const realIp = headers.get(singleHeaders[1]);
  if (realIp) {
    const parsed = normalizeIpCandidate(realIp);
    if (parsed) return parsed;
  }

  return "unknown";
}

export function buildConsentRecord(input: {
  request: Request;
  termsVersion?: string;
  termsHash?: string;
  privacyVersion?: string;
  privacyHash?: string;
  consentScope?: string;
  acceptedAt?: string;
  userId?: string | null;
  sessionId?: string | null;
  otpVerifiedAt?: string | null;
  method?: ConsentMethod | string;
}): ConsentRecord {
  const { headers } = input.request;
  const userAgent = headers.get("user-agent")?.trim().slice(0, 512) || "unknown";

  return {
    termsVersion: input.termsVersion ?? CURRENT_TERMS_VERSION,
    termsHash: input.termsHash ?? CURRENT_TERMS_HASH,
    privacyVersion: input.privacyVersion ?? CURRENT_PRIVACY_VERSION,
    privacyHash: input.privacyHash ?? CURRENT_PRIVACY_HASH,
    consentScope: input.consentScope ?? DEFAULT_CONSENT_SCOPE,
    acceptedAt: input.acceptedAt ?? new Date().toISOString(),
    ipAddress: extractTrustedClientIp(headers),
    userAgent,
    userId: input.userId ?? null,
    sessionId: input.sessionId ?? null,
    otpVerifiedAt: input.otpVerifiedAt ?? null,
    method: input.method ?? "PUBLIC_DEPOSIT_FORM",
  };
}

export function formatConsentReceiptText(input: {
  consent: ConsentRecord;
  depositId?: string;
  publicSlug?: string;
  guestName?: string | null;
  guestEmail?: string | null;
  auditEventId?: string | null;
}): string {
  const { consent } = input;
  const lines = [
    "COMPROBANTE DE CONSENTIMIENTO ELECTRÓNICO — RENTTRUST DEPOSITS",
    "================================================================",
    ...(input.auditEventId ? [`ID de auditoría: ${input.auditEventId}`] : []),
    ...(input.depositId ? [`ID de depósito: ${input.depositId}`] : []),
    ...(input.publicSlug ? [`Enlace público: /d/${input.publicSlug}`] : []),
    ...(input.guestName ? [`Huésped: ${input.guestName}`] : []),
    ...(input.guestEmail ? [`Correo electrónico: ${input.guestEmail}`] : []),
    `Fecha y hora (UTC): ${consent.acceptedAt}`,
    `Alcance del consentimiento: ${consent.consentScope}`,
    `Método de aceptación: ${consent.method}`,
    `Versión de Términos: ${consent.termsVersion}`,
    `Hash SHA-256 Términos: ${consent.termsHash}`,
    `Versión de Privacidad: ${consent.privacyVersion}`,
    `Hash SHA-256 Privacidad: ${consent.privacyHash}`,
    `Dirección IP registrada: ${consent.ipAddress}`,
    `Agente de usuario: ${consent.userAgent}`,
    `Usuario autenticado: ${consent.userId ?? "no autenticado (pre-OTP)"}`,
    `Sesión: ${consent.sessionId ?? "no iniciada"}`,
    `Verificación OTP (UTC): ${consent.otpVerifiedAt ?? "pendiente"}`,
    "",
    "Respaldo emitido conforme a la Ley N.º 7472, Ley N.º 7527 y Ley N.º 8968 (Costa Rica).",
  ];
  return lines.join("\n");
}

export const FISCAL_INVOICE_NOTICE_ID = "cr-invoice-notice-retained-v1";

export interface FiscalReceiptBreakdown {
  custodyLabel: string;
  claimCategory: ClaimCategory;
  claimCategoryLabel: string;
  depositAmount: number;
  /** Balance the escrow actually distributed; equals `depositAmount` when it held the full deposit. */
  settledBalance: number;
  retainedAmount: number;
  refundedAmount: number;
  currency: string;
  invoiceNotice: string | null;
  /** Stable identifier for the invoice notice wording, so an audit row can reproduce it. */
  invoiceNoticeId: string | null;
  /** On-chain fees (platform + Trustless Work 0.3%); zero when no fee percent is given. */
  platformFee: number;
  networkFee: number;
  /** 50/50 split of total escrow fees between guest and host. */
  guestFeeShare: number;
  hostFeeShare: number;
  /** What each party actually receives after their 50% fee share. */
  refundedNetAmount: number;
  retainedNetAmount: number;
  fxNotice: string;
  summaryText: string;
}

function formatFiscalAmount(amount: number, currency: string): string {
  const code = currency === "USDC" ? "USD" : currency;
  const formatted = new Intl.NumberFormat(code === "CRC" ? "es-CR" : "en-US", {
    style: "currency",
    currency: code === "CRC" ? "CRC" : "USD",
    maximumFractionDigits: code === "CRC" ? 0 : 2,
  }).format(amount);
  return code === "CRC" ? formatted : `${formatted} USD`;
}

const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

function buildCategoryInvoiceNotice(
  claimCategory: ClaimCategory,
  retainedAmount: number,
  currency: string,
): string | null {
  if (retainedAmount <= 0) return null;
  const formattedRetained = formatFiscalAmount(retainedAmount, currency);
  const label = getClaimCategoryLabel(claimCategory);

  if (claimCategory === "EXTRA_CONSUMPTION" || claimCategory === "UNPAID_RENT") {
    return `Categoría: ${label}. El alojamiento debe emitir comprobante electrónico ante el Ministerio de Hacienda con IVA del 13% sobre el monto retenido por consumo o hospedaje (${formattedRetained}).`;
  }

  const detail = claimCategory === "DAMAGE" ? "daños físicos" : "reposición de llaves/accesos";
  return `Categoría: ${label}. Esta retención corresponde a indemnización o reposición (${detail}) y no a un servicio de hospedaje; el alojamiento debe verificar con su asesor fiscal si corresponde emitir comprobante electrónico por servicios de reparación o reposición (${formattedRetained}).`;
}

/**
 * Builds the Costa Rica fiscal breakdown for a security deposit and optional retention.
 *
 * Fees follow the 50/50 policy settlement; the custody line is labelled as not subject to IVA and
 * the invoice notice depends on the claim category of the retention.
 */
export function buildFiscalReceiptBreakdown(input: {
  depositAmount: number;
  retainedAmount: number;
  currency: string;
  claimCategory?: ClaimCategory;
  platformFeePercent?: number;
  method?: PolicyPaymentMethod;
  /**
   * Live escrow balance that was actually distributed (e.g. `resolveEscrowSplit`'s
   * settled balance). Fees are deducted on-chain from this balance, so fee lines use it
   * whenever it differs from `depositAmount` (yield, prior partial release, shortfall).
   * Without it, fees use `depositAmount`, which is exact only when the escrow holds the
   * full deposit.
   */
  settledBalance?: number;
  /**
   * What each party actually receives under the 50/50 policy (e.g. `resolveEscrowSplit`'s
   * hostPayoutAmount/guestPayoutAmount). When absent, nets are recomputed with the same 50/50
   * policy formula and the same settled basis as the fee lines.
   */
  settledNet?: { retained: number; refunded: number };
}): FiscalReceiptBreakdown {
  const depositAmount = Math.max(0, Number(input.depositAmount) || 0);
  const retainedAmount = Math.min(depositAmount, Math.max(0, Number(input.retainedAmount) || 0));
  const refundedAmount = Math.max(0, depositAmount - retainedAmount);
  const settledBalance = input.settledBalance === undefined
    ? depositAmount
    : Math.max(0, Number(input.settledBalance) || 0);
  const claimCategory: ClaimCategory = isClaimCategory(input.claimCategory) ? input.claimCategory : "DAMAGE";
  const claimCategoryLabel = getClaimCategoryLabel(claimCategory);
  const custodyLabel = CUSTODY_NON_SUBJECT_LABEL;
  const invoiceNotice = buildCategoryInvoiceNotice(claimCategory, retainedAmount, input.currency);
  const invoiceNoticeId = invoiceNotice ? FISCAL_INVOICE_NOTICE_ID : null;

  const withFees = input.platformFeePercent !== undefined;
  const settledRetained =
    settledBalance === depositAmount
      ? retainedAmount
      : depositAmount > 0
        ? Math.round(((settledBalance * retainedAmount) / depositAmount) * 1e6) / 1e6
        : 0;
  const settlement = withFees
    ? computePolicySettlement({
        depositGross: settledBalance,
        retainedGross: settledRetained,
        platformFeePercent: input.platformFeePercent,
        method: input.method,
      })
    : null;
  const fees = settlement?.escrowFees ?? null;
  const guestFeeShare = settlement?.guestEscrowFeeShare ?? 0;
  const hostFeeShare = settlement?.hostEscrowFeeShare ?? 0;
  const retainedNetAmount = input.settledNet?.retained ?? settlement?.hostNet ?? retainedAmount;
  const refundedNetAmount = input.settledNet?.refunded ?? settlement?.guestNet ?? refundedAmount;
  const hostFeeReceivable = settlement?.hostFeeReceivable ?? 0;
  const guestFeeReceivable = settlement?.guestFeeReceivable ?? 0;
  const advanceTotal = input.settledNet
    ? Math.max(0, Math.round(((fees ? fees.platformFee + fees.trustlessWorkFee : 0) + retainedNetAmount + refundedNetAmount - settledBalance) * 1e6) / 1e6)
    : Math.round((hostFeeReceivable + guestFeeReceivable) * 1e6) / 1e6;

  // Printed fee/net lines must add up to the settled balance (plus any RentTrust fee advance) at
  // display precision. Each line is rounded on its own, then the last net line absorbs the rounding
  // residual. Only done when the exact figures already reconcile; otherwise lines are printed as-is.
  const printed = {
    platformFee: fees?.platformFee ?? 0,
    networkFee: fees?.trustlessWorkFee ?? 0,
    retainedNet: retainedNetAmount,
    refundedNet: refundedNetAmount,
  };
  if (fees) {
    const scale = input.currency === "CRC" ? 1 : 100;
    const units = (n: number) => Math.round(n * scale);
    const exactSum = fees.platformFee + fees.trustlessWorkFee + retainedNetAmount + refundedNetAmount;
    const expectedTotal = settledBalance + advanceTotal;
    if (Math.abs(exactSum - expectedTotal) < 1e-6) {
      const platformFee = units(fees.platformFee);
      const networkFee = units(fees.trustlessWorkFee);
      const retainedNet = units(retainedNetAmount);
      const refundedNet = units(refundedNetAmount);
      const expectedUnits = units(settledBalance) + units(hostFeeReceivable) + units(guestFeeReceivable);
      const residual = expectedUnits - platformFee - networkFee - retainedNet - refundedNet;
      printed.platformFee = platformFee / scale;
      printed.networkFee = networkFee / scale;
      printed.retainedNet = (retainedNet + (retainedNetAmount > 0 ? residual : 0)) / scale;
      printed.refundedNet = (refundedNet + (retainedNetAmount > 0 ? 0 : residual)) / scale;
    }
  }

  const lines = [
    `${custodyLabel}: ${formatFiscalAmount(depositAmount, input.currency)}`,
    // Gross claim amounts stay deposit-based; disclose the balance the escrow actually
    // distributed whenever it differs so the fee and net lines reconcile with it.
    ...(settledBalance !== depositAmount
      ? [`Saldo liquidado en escrow: ${formatFiscalAmount(settledBalance, input.currency)}`]
      : []),
    `Monto bruto devuelto al huésped: ${formatFiscalAmount(refundedAmount, input.currency)}`,
    ...(invoiceNotice
      ? [
          `Categoría de retención: ${claimCategoryLabel}`,
          `Monto bruto retenido: ${formatFiscalAmount(retainedAmount, input.currency)}`,
          invoiceNotice,
        ]
      : []),
    ...(fees
      ? [
          `Comisión de plataforma (${fees.platformFeePercent}%): ${formatFiscalAmount(printed.platformFee, input.currency)}`,
          `Comisión de red Trustless Work (0.3%): ${formatFiscalAmount(printed.networkFee, input.currency)}`,
          `Comisiones divididas 50/50 — Huésped: ${formatFiscalAmount(guestFeeShare, input.currency)} · Alojamiento: ${formatFiscalAmount(hostFeeShare, input.currency)}`,
          `Neto recibido por el huésped: ${formatFiscalAmount(printed.refundedNet, input.currency)}`,
          ...(retainedAmount > 0 ? [`Neto recibido por el alojamiento: ${formatFiscalAmount(printed.retainedNet, input.currency)}`] : []),
          ...(hostFeeReceivable > 0
            ? [`Incluye adelanto de RentTrust por la comisión del alojamiento: ${formatFiscalAmount(hostFeeReceivable, input.currency)}`]
            : []),
          ...(guestFeeReceivable > 0
            ? [`Incluye adelanto de RentTrust por la comisión del huésped: ${formatFiscalAmount(guestFeeReceivable, input.currency)}`]
            : []),
          FX_SETTLEMENT_NOTICE,
        ]
      : []),
  ];

  return {
    custodyLabel,
    claimCategory,
    claimCategoryLabel,
    depositAmount,
    settledBalance,
    retainedAmount,
    refundedAmount,
    currency: input.currency,
    invoiceNotice,
    invoiceNoticeId,
    platformFee: fees?.platformFee ?? 0,
    networkFee: fees?.trustlessWorkFee ?? 0,
    guestFeeShare,
    hostFeeShare,
    refundedNetAmount,
    retainedNetAmount,
    fxNotice: FX_SETTLEMENT_NOTICE,
    summaryText: lines.join("\n"),
  };
}
