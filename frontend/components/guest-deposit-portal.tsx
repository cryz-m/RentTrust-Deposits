"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrivalEvidenceCard, type ArrivalEvidenceItem } from "@/components/arrival-evidence-card";
import { GuestClaimResponseCard } from "@/components/guest-claim-response-card";
import { GuestPaymentFlow } from "@/components/guest-payment-flow";
import { OtpLoginCard } from "@/components/otp-login-card";
import { formatAutoReturnWindow, formatPublicAmount, getDepositStatusMeta } from "@/lib/deposit-ui";
import {
  CURRENT_PRIVACY_HASH,
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_HASH,
  CURRENT_TERMS_VERSION,
  DEFAULT_CONSENT_SCOPE,
  isClaimCategory,
  type ClaimCategory,
} from "@/lib/legal-cr";

interface ConsentReceiptData {
  auditEventId: string | null;
  termsVersion: string;
  termsHash: string;
  privacyVersion: string;
  privacyHash: string;
  acceptedAt: string;
  receiptText: string;
}

interface AuthenticatedDepositDetail {
  id: string; publicSlug: string; guestName: string | null; guestEmail: string; reservationCode: string | null;
  property: {
    id: string; name: string; address: string | null; currency: string; reviewWindowHours: number;
    arrivalEvidenceWindowHours: number;
    metadata: { summary?: string; photoUrl?: string; coveredConcepts?: string[] };
  };
  escrowRecord?: { fundTxHash: string | null; releaseTxHash: string | null; platformFeeBps?: number } | null;
  latestClaim?: { id: string; category?: ClaimCategory; status: string; claimedAmount: number; resolvedHostAmount?: number | null; currency: string; reason: string; createdAt: string } | null;
  evidenceSummary?: { total: number; byStage: Record<string, number> };
  arrivalEvidence?: ArrivalEvidenceItem[];
}

interface PublicDepositData {
  status: string; amount: number; currency: string;
  checkInAt: string; checkoutAt: string; stayLengthDays?: number; stayReviewStatus?: string;
  checkedInAt?: string | null; arrivalEvidenceEndsAt?: string | null;
  reviewDeadlineAt?: string | null;
  latestClaim?: { category: ClaimCategory | string } | null;
  property: { type: string; accessibilityFeatures?: string[]; accessibilityNotes?: string | null };
  authenticatedDetail?: AuthenticatedDepositDetail;
}

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  HOTEL: "Hotel", AIRBNB: "Airbnb", VACATION_RENTAL: "Alquiler vacacional", OTHER: "Alojamiento",
};

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("es-CR", { day: "numeric", month: "short", year: "numeric" });
const fieldCls = "mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

type PortalUser = { id: string; email: string; role: string };

export function GuestDepositPortal({ slug, initialUser = null }: { slug: string; initialUser?: PortalUser | null }) {
  const [deposit, setDeposit] = useState<PublicDepositData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [authUser, setAuthUser] = useState<PortalUser | null>(initialUser);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [consentReceipt, setConsentReceipt] = useState<ConsentReceiptData | null>(null);
  const [receiptCopied, setReceiptCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stepTwoRef = useRef<HTMLParagraphElement>(null);
  const stepThreeRef = useRef<HTMLDivElement>(null);
  const isFirstLoad = useRef(true);

  useEffect(() => {
    if (step === 2) stepTwoRef.current?.focus();
    if (step === 3) stepThreeRef.current?.focus();
  }, [step]);

  useEffect(() => {
    let active = true;
    // The session is resolved on the server for the first load; /api/auth/me is only needed after an in-portal login.
    const skipMe = isFirstLoad.current;
    isFirstLoad.current = false;
    Promise.all([
      fetch(`/api/public/deposits/${encodeURIComponent(slug)}`),
      skipMe ? Promise.resolve(null) : fetch("/api/auth/me").catch(() => null),
    ])
      .then(async ([depRes, meRes]) => {
        if (!active) return;
        if (!depRes.ok) return setNotFound(true);
        const data = (await depRes.json()) as { deposit: PublicDepositData };
        setDeposit(data.deposit);
        setGuestName(data.deposit.authenticatedDetail?.guestName ?? "");
        setGuestEmail(data.deposit.authenticatedDetail?.guestEmail ?? "");
        if (meRes?.ok) {
          const me = (await meRes.json()) as { user?: { userId?: string; id?: string; email: string; role: string } };
          if (me.user?.email) setAuthUser({ id: me.user.id ?? me.user.userId ?? "", email: me.user.email, role: me.user.role });
        }
      })
      .catch(() => active && setNotFound(true))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [slug, authUser?.id]);

  async function handleSubmitInfo(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true); setError(null);
    try {
      const res = await fetch(`/api/public/deposits/${encodeURIComponent(slug)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          guestName,
          guestEmail,
          guestPhone,
          documentId,
          acceptedTerms,
          termsVersion: CURRENT_TERMS_VERSION,
          termsHash: CURRENT_TERMS_HASH,
          privacyVersion: CURRENT_PRIVACY_VERSION,
          privacyHash: CURRENT_PRIVACY_HASH,
          consentScope: DEFAULT_CONSENT_SCOPE,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        return setError(body.error ?? "Revisa los datos e intenta nuevamente.");
      }
      const body = (await res.json().catch(() => ({}))) as { consentReceipt?: ConsentReceiptData };
      if (body.consentReceipt) setConsentReceipt(body.consentReceipt);
      setStep(authUser ? 3 : 2);
    } catch { setError("Error de conexión. Intenta nuevamente."); } finally { setSubmitting(false); }
  }

  function handleDownloadReceipt() {
    if (!consentReceipt) return;
    const blob = new Blob([consentReceipt.receiptText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `renttrust-consentimiento-${slug}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopyReceipt() {
    if (!consentReceipt) return;
    try {
      await navigator.clipboard.writeText(consentReceipt.receiptText);
      setReceiptCopied(true);
      setTimeout(() => setReceiptCopied(false), 2000);
    } catch {
      setReceiptCopied(false);
    }
  }

  if (loading) return <div role="status" className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-sm">Cargando detalles de tu estadía...</div>;
  if (notFound || !deposit) return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-lg font-bold text-slate-900">Enlace de depósito no disponible</h1>
      <p className="mt-2 text-sm text-slate-600">Verifica con tu anfitrión que el enlace sea correcto o siga vigente.</p>
    </div>
  );

  const detail = deposit.authenticatedDetail;
  const privateProperty = detail?.property;
  const meta = privateProperty?.metadata ?? {};
  const propertyLabel = privateProperty?.name ?? PROPERTY_TYPE_LABELS[deposit.property.type] ?? "Alojamiento";
  const claim = detail?.latestClaim ?? null;
  const statusMeta = getDepositStatusMeta(deposit.status);
  const isProtected = ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW", "RELEASED", "RESOLVED_SPLIT"].includes(deposit.status);
  const isPostOnboarding = isProtected || ["CLAIM_PROPOSED", "DISPUTE_OPEN"].includes(deposit.status);
  const retainedAmount = deposit.status === "RESOLVED_SPLIT" ? (claim?.resolvedHostAmount ?? 0) : 0;
  const rawCategory = claim?.category ?? deposit.latestClaim?.category;
  const claimCategory = isClaimCategory(rawCategory) ? rawCategory : undefined;
  const platformFeePercent =
    detail?.escrowRecord?.platformFeeBps !== undefined ? detail.escrowRecord.platformFeeBps / 100 : undefined;
  const emailLocked = Boolean(authUser?.role === "GUEST" && detail?.guestEmail && guestEmail.toLowerCase() === detail.guestEmail.toLowerCase());
  const fields = [
    ["Nombre completo", "text", guestName, setGuestName, "Sofía Ramírez", true, "name", false],
    ["Correo electrónico", "email", guestEmail, setGuestEmail, "sofia@correo.com", true, "email", emailLocked],
    ["WhatsApp", "tel", guestPhone, setGuestPhone, "+506 8888 8888", true, "tel", false],
    ["Documento opcional", "text", documentId, setDocumentId, "Cédula o pasaporte", false, "off", false],
  ] as const;

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {meta.photoUrl && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={meta.photoUrl}
            alt={`Fotografía de ${propertyLabel}`}
            className="h-44 w-full object-cover"
          />
        )}
        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-emerald-800">Depósito de garantía reembolsable</p>
              <h1 className="mt-1 text-xl font-bold text-slate-900">{propertyLabel}</h1>
              {privateProperty?.address && <p className="text-xs text-slate-600">{privateProperty.address}</p>}
            </div>
            <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
              <span className="sr-only">Estado: </span>
              {statusMeta.label}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm">
            <div><p className="text-xs text-slate-600">Monto reembolsable</p><p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">{formatPublicAmount(deposit.amount, deposit.currency)}</p></div>
            <div><p className="text-xs text-slate-600">Estadía</p><p className="mt-0.5 font-medium text-slate-800">{fmtDate(deposit.checkInAt)} – {fmtDate(deposit.checkoutAt)}</p></div>
          </div>
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            {privateProperty
              ? formatAutoReturnWindow(privateProperty.reviewWindowHours)
              : deposit.reviewDeadlineAt
                ? `Revisión hasta el ${fmtDate(deposit.reviewDeadlineAt)}`
                : "Devolución automática al vencer el plazo de revisión."}
          </p>
          {deposit.stayReviewStatus === "PENDING_REVIEW" && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
              Estadía larga en revisión: el depósito no puede fondearse hasta que el equipo apruebe la estadía.
            </p>
          )}
          {deposit.stayReviewStatus === "REJECTED" && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              La revisión de la estadía larga fue rechazada. Contacta al anfitrión.
            </p>
          )}
          {meta.coveredConcepts && meta.coveredConcepts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {meta.coveredConcepts.map((item) => <span key={item} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{item}</span>)}
            </div>
          )}
          {((deposit.property.accessibilityFeatures?.length ?? 0) > 0 || deposit.property.accessibilityNotes) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">Accesibilidad del alojamiento</p>
              {(deposit.property.accessibilityFeatures?.length ?? 0) > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {deposit.property.accessibilityFeatures!.map((feature) => <span key={feature} className="rounded-full bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">{feature}</span>)}
                </div>
              )}
              {deposit.property.accessibilityNotes && <p className="mt-1.5">{deposit.property.accessibilityNotes}</p>}
            </div>
          )}
        </div>
      </section>

      {isProtected && detail && (
        <>
          <GuestPaymentFlow
            id={detail.id} amount={deposit.amount} currency={deposit.currency} status={deposit.status}
            reviewDeadlineAt={deposit.reviewDeadlineAt} propertyName={propertyLabel} guestName={guestName || detail.guestName}
            fundTxHash={detail.escrowRecord?.fundTxHash} releaseTxHash={detail.escrowRecord?.releaseTxHash}
            retainedAmount={retainedAmount} claimCategory={claimCategory} platformFeePercent={platformFeePercent}
          />
          {deposit.status !== "RELEASED" && deposit.status !== "RESOLVED_SPLIT" && (
            <ArrivalEvidenceCard
              depositId={detail.id} status={deposit.status} checkInAt={deposit.checkInAt}
              checkedInAt={deposit.checkedInAt} arrivalEvidenceEndsAt={deposit.arrivalEvidenceEndsAt}
              windowHours={privateProperty?.arrivalEvidenceWindowHours} initialItems={detail.arrivalEvidence}
            />
          )}
        </>
      )}

      {isProtected && !detail && (
        <div className="space-y-3">
          <p className="text-center text-sm font-medium text-slate-700">Verifica tu correo para ver y gestionar tu depósito.</p>
          <OtpLoginCard role="GUEST" nextPath={`/d/${slug}`} onAuthenticated={setAuthUser} />
        </div>
      )}

      {deposit.status === "CLAIM_PROPOSED" && detail && claim && (
        <GuestClaimResponseCard
          depositId={detail.id} depositAmount={deposit.amount} currency={deposit.currency}
          claim={claim} hostEvidenceCount={detail.evidenceSummary?.byStage?.CHECKOUT_CLAIM ?? 0}
          onResolved={(nextStatus) =>
            setDeposit((prev) => {
              if (!prev) return prev;
              const prevDetail = prev.authenticatedDetail;
              const updatedDetail =
                prevDetail && nextStatus === "RESOLVED_SPLIT" && prevDetail.latestClaim
                  ? {
                      ...prevDetail,
                      latestClaim: {
                        ...prevDetail.latestClaim,
                        resolvedHostAmount: prevDetail.latestClaim.resolvedHostAmount ?? prevDetail.latestClaim.claimedAmount,
                      },
                    }
                  : prevDetail;
              return { ...prev, status: nextStatus, ...(updatedDetail ? { authenticatedDetail: updatedDetail } : {}) };
            })
          }
        />
      )}

      {deposit.status === "CLAIM_PROPOSED" && !detail && (
        <div className="space-y-3">
          <p className="text-center text-sm font-medium text-slate-700">Verifica tu correo para revisar el reclamo y responder.</p>
          <OtpLoginCard role="GUEST" nextPath={`/d/${slug}`} onAuthenticated={setAuthUser} />
        </div>
      )}

      {!isPostOnboarding && (
        <ol
          aria-label="Progreso del depósito"
          className="grid grid-cols-3 gap-2 text-center text-xs font-semibold"
        >
          {([[1, "1. Tus datos"], [2, "2. Verificación"], [3, "3. Depósito"]] as const).map(([idx, label]) => (
            <li
              key={idx}
              aria-current={step === idx ? "step" : undefined}
              className={`rounded-xl px-2 py-2 ${step === idx ? "bg-emerald-700 text-white" : step > idx ? "bg-emerald-100 text-emerald-800" : "border border-slate-200 bg-white text-slate-600"}`}
            >
              {label}
            </li>
          ))}
        </ol>
      )}

      {!isPostOnboarding && step === 1 && (
        <form
          onSubmit={handleSubmitInfo}
          aria-describedby={error ? "guest-info-error" : undefined}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <h2 className="text-base font-bold text-slate-900">Confirma tus datos de huésped</h2>
          {error && (
            <p
              id="guest-info-error"
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
            >
              {error}
            </p>
          )}
          {fields.map(([label, type, val, setVal, placeholder, req, autoComplete, readOnly]) => (
            <label key={label} className="block text-sm font-medium text-slate-700">
              {label}
              <input
                type={type}
                required={req}
                readOnly={readOnly}
                autoComplete={autoComplete}
                value={val}
                onChange={(e) => setVal(e.target.value)}
                placeholder={placeholder}
                className={`${fieldCls}${readOnly ? " bg-slate-100 text-slate-600" : ""}`}
              />
            </label>
          ))}
          <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
            <input
              type="checkbox"
              required
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
            />
            <span>
              Acepto las reglas del depósito de garantía reembolsable, el plazo de revisión, los{" "}
              <Link
                href="/legal/terms"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                términos y condiciones ({CURRENT_TERMS_VERSION})
                <span className="sr-only"> (abre en una pestaña nueva)</span>
              </Link>{" "}
              y el{" "}
              <Link
                href="/legal/privacy"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                aviso de privacidad
                <span className="sr-only"> (abre en una pestaña nueva)</span>
              </Link>
              .
            </span>
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
          >
            {submitting ? "Guardando..." : "Continuar"}
          </button>
        </form>
      )}

      {!isPostOnboarding && consentReceipt && (step === 2 || step === 3) && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-700 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-slate-900">
                Consentimiento registrado ({consentReceipt.termsVersion})
              </p>
              <p className="text-slate-600">
                Respaldo emitido el {new Date(consentReceipt.acceptedAt).toLocaleString("es-CR")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadReceipt}
                className="min-h-[36px] rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-1.5 font-semibold text-white transition hover:bg-emerald-800"
              >
                Descargar comprobante
              </button>
              <button
                type="button"
                onClick={handleCopyReceipt}
                className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                {receiptCopied ? "Copiado" : "Copiar comprobante"}
              </button>
            </div>
          </div>
        </div>
      )}

      {!isPostOnboarding && step === 2 && (
        <div className="space-y-3">
          <p
            ref={stepTwoRef}
            tabIndex={-1}
            className="text-center text-sm font-medium text-slate-700"
          >
            Te enviamos un código a tu correo para proteger tu depósito
          </p>
          <OtpLoginCard
            role="GUEST"
            nextPath={`/d/${slug}`}
            initialEmail={guestEmail}
            autoSendOtp
            onAuthenticated={(user) => {
              setAuthUser(user);
              setStep(3);
            }}
          />
        </div>
      )}

      {!isPostOnboarding && step === 3 && detail && (
        <div className="space-y-4">
          <div
            ref={stepThreeRef}
            tabIndex={-1}
            role="status"
            className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-sm text-emerald-800"
          >
            Sesión verificada como <span className="font-semibold">{authUser?.email ?? detail.guestEmail}</span>.
          </div>
          <GuestPaymentFlow
            id={detail.id} amount={deposit.amount} currency={deposit.currency} status={deposit.status}
            reviewDeadlineAt={deposit.reviewDeadlineAt} propertyName={propertyLabel} guestName={guestName || detail.guestName}
            fundTxHash={detail.escrowRecord?.fundTxHash} releaseTxHash={detail.escrowRecord?.releaseTxHash}
            onFunded={(updated) => setDeposit((prev) => {
              if (!prev) return prev;
              const current = prev.authenticatedDetail;
              return {
                ...prev, status: updated.status, reviewDeadlineAt: updated.reviewDeadlineAt ?? prev.reviewDeadlineAt,
                authenticatedDetail: current ? {
                  ...current,
                  escrowRecord: {
                    fundTxHash: updated.fundTxHash ?? current.escrowRecord?.fundTxHash ?? null,
                    releaseTxHash: updated.releaseTxHash ?? current.escrowRecord?.releaseTxHash ?? null,
                  },
                } : current,
              };
            })}
          />
        </div>
      )}
    </div>
  );
}
