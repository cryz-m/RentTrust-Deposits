export type NotificationTemplate =
  | "OTP_VERIFICATION"
  | "DEPOSIT_FUNDED"
  | "ARRIVAL_WINDOW_OPEN"
  | "CHECKOUT_REVIEW_REMINDER"
  | "CLAIM_PROPOSED"
  | "CLAIM_ACCEPTED_BY_GUEST"
  | "CLAIM_ACCEPTED_RECEIPT"
  | "CLAIM_DISPUTED_BY_GUEST"
  | "CLAIM_ESCALATED"
  | "INTERNAL_REVIEW_PROPOSED"
  | "INTERNAL_REVIEW_APPEALED"
  | "DISPUTE_RESOLVED"
  | "DEPOSIT_RELEASED"
  | "STAY_REQUEST_RECEIVED"
  | "STAY_REQUEST_APPROVED"
  | "STAY_REQUEST_DECLINED";

export type NotificationLocale = "es" | "en";

export interface NotificationEmailInput {
  template: NotificationTemplate;
  locale?: NotificationLocale;
  data?: Record<string, string | number | undefined>;
}

export interface RenderedNotificationEmail {
  subject: string;
  html: string;
  text: string;
}

type CopyEntry = { subject: string; heading: string; body: string; cta: string; path: string };

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const val = (data: Record<string, string | number | undefined> | undefined, key: string, fallback = "") =>
  data?.[key] !== undefined && data[key] !== "" ? String(data[key]) : fallback;

function buildCopy(template: NotificationTemplate, locale: NotificationLocale, d?: Record<string, string | number | undefined>): CopyEntry {
  const amt = `${val(d, "amount", "0")} ${val(d, "currency", "USDC")}`.trim();
  const prop = val(d, "propertyName", locale === "en" ? "your stay" : "tu estadía");
  const slug = val(d, "depositSlug");
  // Guest-facing deposit page lives at /d/[slug] (app/d/[slug]/page.tsx).
  const depositPath = slug ? `/d/${slug}` : "/dashboard";
  const claimAmt = `${val(d, "claimedAmount", "0")} ${val(d, "currency", "USDC")}`.trim();
  const requester = val(d, "guestName", locale === "en" ? "A guest" : "Un huésped");
  const split = `${val(d, "hostAmount", "0")} / ${val(d, "guestAmount", "0")} ${val(d, "currency", "USDC")}`.trim();

  if (locale === "en") {
    const map: Record<NotificationTemplate, CopyEntry> = {
      OTP_VERIFICATION: { subject: "Your RentTrust verification code", heading: "Verification Code", body: `Use code ${val(d, "code", "------")} to sign in. It expires in ${val(d, "expiresInMinutes", "10")} minutes.`, cta: "Open RentTrust", path: "/login" },
      DEPOSIT_FUNDED: { subject: `Deposit funded (${amt})`, heading: "Escrow Deposit Funded", body: `The security deposit of ${amt} for ${prop} is now secured in escrow.`, cta: "View Deposit", path: depositPath },
      ARRIVAL_WINDOW_OPEN: { subject: `Check-in photo window open — ${prop}`, heading: "Arrival Window Open", body: `Your check-in window for ${prop} is open. Upload up to 3 arrival photos to document property condition.`, cta: "Upload Arrival Photos", path: depositPath },
      CHECKOUT_REVIEW_REMINDER: { subject: `Checkout review reminder — ${prop}`, heading: "Checkout Review Window", body: `The checkout review window for ${prop} is active. Approve release or submit a documented claim before the deadline.`, cta: "Review Checkout", path: "/dashboard" },
      CLAIM_PROPOSED: { subject: `Claim proposed on deposit (${claimAmt})`, heading: "Partial Claim Proposed", body: `A claim of ${claimAmt} was proposed${val(d, "reason") ? `: ${val(d, "reason")}` : "."} Review the evidence and respond.`, cta: "Review Claim", path: depositPath },
      CLAIM_ACCEPTED_BY_GUEST: { subject: `Guest accepted your claim (${claimAmt})`, heading: "Claim accepted", body: `The guest accepted the ${claimAmt} claim. The split was settled on-chain.`, cta: "View deposit", path: depositPath },
      CLAIM_ACCEPTED_RECEIPT: { subject: `Claim accepted and settled (${claimAmt})`, heading: "Claim settlement receipt", body: `You accepted the ${claimAmt} claim. The deposit split was settled on-chain.`, cta: "View receipt", path: depositPath },
      CLAIM_DISPUTED_BY_GUEST: { subject: `Guest disputed your claim (${claimAmt})`, heading: "Claim sent to internal review", body: `The guest disputed the ${claimAmt} claim${val(d, "reason") ? `: "${val(d, "reason")}"` : "."} An internal reviewer will review both sides.`, cta: "View deposit", path: depositPath },
      CLAIM_ESCALATED: { subject: `Claim escalated to internal review (${claimAmt})`, heading: "Claim escalated to internal review", body: `The guest did not respond to the ${claimAmt} claim within 48 hours, so it moved to internal review.`, cta: "View deposit", path: depositPath },
      INTERNAL_REVIEW_PROPOSED: { subject: `Internal review proposal ready — ${prop}`, heading: "Proposed resolution for your review", body: `An internal reviewer proposed a split (Host / Guest: ${split})${val(d, "reason") ? ` — ${val(d, "reason")}` : "."} Both parties must consent before funds move, or either party may appeal within 72 hours.`, cta: "Review & respond", path: depositPath },
      INTERNAL_REVIEW_APPEALED: { subject: `Internal review proposal appealed — ${prop}`, heading: "Resolution appealed · Funds remain in custody", body: `One party appealed the internal review proposal${val(d, "reason") ? `: "${val(d, "reason")}"` : "."} The deposit stays frozen in DISPUTE_OPEN; no split will execute unilaterally. Parties may voluntarily opt in to an accredited RAC center (Costa Rica Law 7727) or reach a mutual agreement.`, cta: "View status", path: depositPath },
      DISPUTE_RESOLVED: { subject: `Dispute resolved — ${prop}`, heading: "Consented Internal Review Resolution", body: `Both parties consented to the internal review split (Host / Guest: ${split}). Funds have been settled accordingly.`, cta: "View Resolution", path: depositPath },
      DEPOSIT_RELEASED: { subject: `Deposit released (${amt})`, heading: "Security Deposit Released", body: `Your security deposit of ${amt} for ${prop} has been released back to you.`, cta: "View Receipt", path: depositPath },
      STAY_REQUEST_RECEIVED: { subject: `New stay request — ${prop}`, heading: "New stay request", body: `${requester} requested a stay at ${prop}. Review the dates and approve or decline it.`, cta: "Review request", path: "/dashboard" },
      STAY_REQUEST_APPROVED: { subject: `Stay request approved — ${prop}`, heading: "Your request was approved", body: `The host approved your stay at ${prop}. Open your link to protect the ${amt} security deposit; it will guide you through the whole stay.`, cta: "Open my stay link", path: depositPath },
      STAY_REQUEST_DECLINED: { subject: `Stay request declined — ${prop}`, heading: "Your request was declined", body: `The host could not accept your stay at ${prop}. You can explore other places in the catalog.`, cta: "Explore places", path: "/propiedades" },
    };
    return map[template];
  }

  const map: Record<NotificationTemplate, CopyEntry> = {
    OTP_VERIFICATION: { subject: "Tu código de verificación RentTrust", heading: "Código de verificación", body: `Usa el código ${val(d, "code", "------")} para ingresar. Expira en ${val(d, "expiresInMinutes", "10")} minutos.`, cta: "Ir a RentTrust", path: "/login" },
    DEPOSIT_FUNDED: { subject: `Depósito fondeado (${amt})`, heading: "Depósito protegido en escrow", body: `El depósito de garantía de ${amt} para ${prop} ya está resguardado en escrow.`, cta: "Ver depósito", path: depositPath },
    ARRIVAL_WINDOW_OPEN: { subject: `Ventana de ingreso abierta — ${prop}`, heading: "Documenta tu llegada", body: `Tu ventana de check-in para ${prop} está abierta. Sube hasta 3 fotos de llegada para respaldar el estado del alojamiento.`, cta: "Subir fotos de llegada", path: depositPath },
    CHECKOUT_REVIEW_REMINDER: { subject: `Recordatorio de revisión de salida — ${prop}`, heading: "Revisión de checkout pendiente", body: `La ventana de revisión para ${prop} está activa. Libera el depósito o registra un reclamo con evidencia antes del vencimiento.`, cta: "Revisar checkout", path: "/dashboard" },
    CLAIM_PROPOSED: { subject: `Reclamo propuesto sobre tu depósito (${claimAmt})`, heading: "Reclamo parcial propuesto", body: `Se propuso un reclamo por ${claimAmt}${val(d, "reason") ? `: ${val(d, "reason")}` : "."} Revisa la evidencia y responde.`, cta: "Revisar reclamo", path: depositPath },
    CLAIM_ACCEPTED_BY_GUEST: { subject: `El huésped aceptó tu reclamo (${claimAmt})`, heading: "Reclamo aceptado", body: `El huésped aceptó el reclamo por ${claimAmt}. La distribución se liquidó on-chain.`, cta: "Ver depósito", path: depositPath },
    CLAIM_ACCEPTED_RECEIPT: { subject: `Reclamo aceptado y liquidado (${claimAmt})`, heading: "Comprobante de liquidación", body: `Aceptaste el reclamo por ${claimAmt}. La liquidación del depósito se completó on-chain.`, cta: "Ver comprobante", path: depositPath },
    CLAIM_DISPUTED_BY_GUEST: { subject: `El huésped objetó tu reclamo (${claimAmt})`, heading: "Reclamo enviado a revisión interna", body: `El huésped objetó el reclamo por ${claimAmt}${val(d, "reason") ? `: "${val(d, "reason")}"` : "."} Un revisor interno analizará la evidencia de ambas partes.`, cta: "Ver depósito", path: depositPath },
    CLAIM_ESCALATED: { subject: `Reclamo escalado a revisión interna (${claimAmt})`, heading: "Reclamo escalado a revisión interna", body: `El huésped no respondió el reclamo por ${claimAmt} en 48 horas, así que pasó a revisión interna.`, cta: "Ver depósito", path: depositPath },
    INTERNAL_REVIEW_PROPOSED: { subject: `Propuesta de revisión interna — ${prop}`, heading: "Propuesta de resolución disponible", body: `Un revisor interno propuso una distribución (Alojamiento / Huésped: ${split})${val(d, "reason") ? ` — ${val(d, "reason")}` : "."} Se requiere el consentimiento de ambas partes para ejecutar el pago, o puedes apelar con motivo escrito en un plazo de 72 horas.`, cta: "Revisar y responder", path: depositPath },
    INTERNAL_REVIEW_APPEALED: { subject: `Propuesta apelada — ${prop}`, heading: "Resolución apelada · Fondos en resguardo", body: `Una de las partes apeló la propuesta de revisión interna${val(d, "reason") ? `: "${val(d, "reason")}"` : "."} El depósito permanece inmovilizado en DISPUTE_OPEN y no se ejecutará liquidación unilateral. Pueden acudir voluntariamente (opt-in post-conflicto) a un centro RAC acreditado conforme a la Ley N.º 7727.`, cta: "Ver detalle", path: depositPath },
    DISPUTE_RESOLVED: { subject: `Disputa resuelta — ${prop}`, heading: "Resolución de revisión interna consentida", body: `Ambas partes consintieron la propuesta de revisión interna (distribución Alojamiento / Huésped: ${split}). Los fondos fueron liquidados.`, cta: "Ver resolución", path: depositPath },
    DEPOSIT_RELEASED: { subject: `Depósito liberado (${amt})`, heading: "Depósito de garantía liberado", body: `Tu depósito de ${amt} para ${prop} ha sido liberado exitosamente.`, cta: "Ver comprobante", path: depositPath },
    STAY_REQUEST_RECEIVED: { subject: `Nueva solicitud de estadía — ${prop}`, heading: "Nueva solicitud de estadía", body: `${requester} solicitó una estadía en ${prop}. Revisa las fechas y apruébala o recházala.`, cta: "Revisar solicitud", path: "/dashboard" },
    STAY_REQUEST_APPROVED: { subject: `Solicitud aprobada — ${prop}`, heading: "Tu solicitud fue aprobada", body: `El anfitrión aprobó tu estadía en ${prop}. Abre tu link para proteger el depósito de ${amt}; te acompaña durante toda la estadía.`, cta: "Abrir mi link de estadía", path: depositPath },
    STAY_REQUEST_DECLINED: { subject: `Solicitud no aceptada — ${prop}`, heading: "Tu solicitud no fue aceptada", body: `El anfitrión no pudo aceptar tu estadía en ${prop}. Puedes explorar otros alojamientos en el catálogo.`, cta: "Explorar alojamientos", path: "/propiedades" },
  };
  return map[template];
}

export function renderNotificationEmail({ template, locale = "es", data }: NotificationEmailInput): RenderedNotificationEmail {
  const copy = buildCopy(template, locale, data);
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
  const actionUrl = val(data, "actionUrl") || `${baseUrl}${val(data, "actionPath", copy.path)}`;
  // Fiscal breakdown (custody / retained / fees / invoice notice) travels with money-moving emails.
  const receipt = val(data, "receipt");
  const text = `${copy.heading}\n\n${copy.body}\n\n${receipt ? `${receipt}\n\n` : ""}${copy.cta}: ${actionUrl}\n\nRentTrust`;
  const receiptHtml = receipt ? `<pre style="font-family:inherit;font-size:13px;line-height:1.5;white-space:pre-wrap;background:#f9fafb;border-radius:8px;padding:12px;margin:0 0 20px;color:#374151">${esc(receipt)}</pre>` : "";
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,sans-serif;background:#f6f7f9;padding:24px;color:#111827"><div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:24px;border:1px solid #e5e7eb"><div style="font-size:13px;font-weight:700;letter-spacing:.04em;color:#0f766e;text-transform:uppercase">RentTrust</div><h1 style="font-size:20px;margin:12px 0 8px">${esc(copy.heading)}</h1><p style="font-size:15px;line-height:1.5;color:#374151;margin:0 0 20px">${esc(copy.body)}</p>${receiptHtml}<a href="${esc(actionUrl)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px">${esc(copy.cta)}</a><p style="font-size:12px;color:#6b7280;margin:24px 0 0">RentTrust — Hospitality Escrow</p></div></body></html>`;
  return { subject: copy.subject, html, text };
}
