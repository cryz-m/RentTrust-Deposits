"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrivalEvidenceCard, type ArrivalEvidenceItem } from "@/components/arrival-evidence-card";
import { GuestClaimResponseCard } from "@/components/guest-claim-response-card";
import { GuestPaymentFlow } from "@/components/guest-payment-flow";
import { OtpLoginCard } from "@/components/otp-login-card";
import { formatAutoReturnWindow, formatPublicAmount, getDepositStatusMeta } from "@/lib/deposit-ui";

interface PublicDepositData {
  id: string; publicSlug: string; status: string; amount: number; currency: string;
  checkInAt: string; checkoutAt: string; stayLengthDays?: number; stayReviewStatus?: string;
  guestName: string | null; guestEmail: string | null;
  checkedInAt?: string | null; arrivalEvidenceEndsAt?: string | null;
  reviewDeadlineAt?: string | null;
  arrivalEvidence?: ArrivalEvidenceItem[];
  latestClaim?: { id: string; claimedAmount: number; reason: string; createdAt: string } | null;
  evidenceSummary?: { total: number; byStage: Record<string, number> };
  escrowRecord?: { fundTxHash: string | null; releaseTxHash: string | null } | null;
  property: {
    name: string; address: string | null; reviewWindowHours: number; arrivalEvidenceWindowHours?: number;
    accessibilityFeatures?: string[]; accessibilityNotes?: string | null;
    metadata: { summary?: string; photoUrl?: string; coveredConcepts?: string[] };
  };
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("es-CR", { day: "numeric", month: "short", year: "numeric" });
const fieldCls = "mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

export function GuestDepositPortal({ slug }: { slug: string }) {
  const [deposit, setDeposit] = useState<PublicDepositData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [authUser, setAuthUser] = useState<{ id: string; email: string; role: string } | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetch(`/api/public/deposits/${encodeURIComponent(slug)}`), fetch("/api/auth/me").catch(() => null)])
      .then(async ([depRes, meRes]) => {
        if (!active) return;
        if (!depRes.ok) return setNotFound(true);
        const data = (await depRes.json()) as { deposit: PublicDepositData };
        setDeposit(data.deposit);
        setGuestName(data.deposit.guestName ?? "");
        setGuestEmail(data.deposit.guestEmail ?? "");
        if (meRes?.ok) {
          const me = (await meRes.json()) as { user?: { userId?: string; id?: string; email: string; role: string } };
          if (me.user?.email) setAuthUser({ id: me.user.id ?? me.user.userId ?? "", email: me.user.email, role: me.user.role });
        }
      })
      .catch(() => active && setNotFound(true))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [slug]);

  async function handleSubmitInfo(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true); setError(null);
    try {
      const res = await fetch(`/api/public/deposits/${encodeURIComponent(slug)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guestName, guestEmail, guestPhone, documentId, acceptedTerms }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        return setError(body.error ?? "Revisa los datos e intenta nuevamente.");
      }
      setStep(authUser ? 3 : 2);
    } catch { setError("Error de conexión. Intenta nuevamente."); } finally { setSubmitting(false); }
  }

  if (loading) return <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-sm">Cargando detalles de tu estadía...</div>;
  if (notFound || !deposit) return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-lg font-bold text-slate-900">Enlace de depósito no disponible</h1>
      <p className="mt-2 text-sm text-slate-600">Verifica con tu anfitrión que el enlace sea correcto o siga vigente.</p>
    </div>
  );

  const { property } = deposit;
  const meta = property.metadata;
  const statusMeta = getDepositStatusMeta(deposit.status);
  const isProtected = ["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW", "RELEASED"].includes(deposit.status);
  const isPostOnboarding = isProtected || ["CLAIM_PROPOSED", "DISPUTE_OPEN", "RESOLVED_SPLIT"].includes(deposit.status);
  const fields = [
    ["Nombre completo", "text", guestName, setGuestName, "Sofía Ramírez", true],
    ["Correo electrónico", "email", guestEmail, setGuestEmail, "sofia@correo.com", true],
    ["WhatsApp", "tel", guestPhone, setGuestPhone, "+506 8888 8888", true],
    ["Documento opcional", "text", documentId, setDocumentId, "Cédula o pasaporte", false],
  ] as const;

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {meta.photoUrl && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={meta.photoUrl} alt={property.name} className="h-44 w-full object-cover" />
        )}
        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-wider text-emerald-700 uppercase">Depósito de garantía reembolsable</p>
              <h1 className="mt-1 text-xl font-bold text-slate-900">{property.name}</h1>
              {property.address && <p className="text-xs text-slate-500">{property.address}</p>}
            </div>
            <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{statusMeta.label}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm">
            <div><p className="text-xs text-slate-500">Monto reembolsable</p><p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">{formatPublicAmount(deposit.amount, deposit.currency)}</p></div>
            <div><p className="text-xs text-slate-500">Estadía</p><p className="mt-0.5 font-medium text-slate-800">{fmtDate(deposit.checkInAt)} – {fmtDate(deposit.checkoutAt)}</p></div>
          </div>
          <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">{formatAutoReturnWindow(property.reviewWindowHours)}</p>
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
          {((property.accessibilityFeatures?.length ?? 0) > 0 || property.accessibilityNotes) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">Accesibilidad del alojamiento</p>
              {(property.accessibilityFeatures?.length ?? 0) > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {property.accessibilityFeatures!.map((feature) => <span key={feature} className="rounded-full bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200">{feature}</span>)}
                </div>
              )}
              {property.accessibilityNotes && <p className="mt-1.5">{property.accessibilityNotes}</p>}
            </div>
          )}
        </div>
      </section>

      {isProtected && (
        <>
          <GuestPaymentFlow
            id={deposit.id} amount={deposit.amount} currency={deposit.currency} status={deposit.status}
            reviewDeadlineAt={deposit.reviewDeadlineAt} propertyName={property.name} guestName={guestName || deposit.guestName}
            fundTxHash={deposit.escrowRecord?.fundTxHash} releaseTxHash={deposit.escrowRecord?.releaseTxHash}
          />
          {deposit.status !== "RELEASED" && (
            <ArrivalEvidenceCard
              depositId={deposit.id} status={deposit.status} checkInAt={deposit.checkInAt}
              checkedInAt={deposit.checkedInAt} arrivalEvidenceEndsAt={deposit.arrivalEvidenceEndsAt}
              windowHours={property.arrivalEvidenceWindowHours} initialItems={deposit.arrivalEvidence}
            />
          )}
        </>
      )}

      {deposit.status === "CLAIM_PROPOSED" && deposit.latestClaim && (
        <GuestClaimResponseCard
          depositId={deposit.id} depositAmount={deposit.amount} currency={deposit.currency}
          claim={deposit.latestClaim} hostEvidenceCount={deposit.evidenceSummary?.byStage?.CHECKOUT_CLAIM ?? 0}
          onResolved={(nextStatus) => setDeposit((prev) => (prev ? { ...prev, status: nextStatus } : prev))}
        />
      )}

      {!isPostOnboarding && (
      <div className="grid grid-cols-3 gap-2 text-center text-xs font-semibold">
        {([[1, "1. Tus datos"], [2, "2. Verificación"], [3, "3. Depósito"]] as const).map(([idx, label]) => (
          <div key={idx} className={`rounded-xl px-2 py-2 ${step === idx ? "bg-emerald-600 text-white" : step > idx ? "bg-emerald-100 text-emerald-800" : "border border-slate-200 bg-white text-slate-500"}`}>{label}</div>
        ))}
      </div>
      )}

      {!isPostOnboarding && step === 1 && (
        <form onSubmit={handleSubmitInfo} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-base font-bold text-slate-900">Confirma tus datos de huésped</h2>
          {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
          {fields.map(([label, type, val, setVal, placeholder, req]) => (
            <label key={label} className="block text-sm font-medium text-slate-700">
              {label}<input type={type} required={req} value={val} onChange={(e) => setVal(e.target.value)} placeholder={placeholder} className={fieldCls} />
            </label>
          ))}
          <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
            <input type="checkbox" required checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600" />
            <span>
              Acepto las reglas del depósito de garantía reembolsable, el plazo de revisión y los{" "}
              <Link href="/legal/terms" target="_blank" className="font-semibold text-emerald-700 underline hover:text-emerald-800">términos legales (Costa Rica)</Link>.
            </span>
          </label>
          <button type="submit" disabled={submitting} className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60">
            {submitting ? "Guardando..." : "Continuar"}
          </button>
        </form>
      )}

      {!isPostOnboarding && step === 2 && (
        <div className="space-y-3">
          <p className="text-center text-sm font-medium text-slate-700">Te enviamos un código a tu correo para proteger tu depósito</p>
          <OtpLoginCard role="GUEST" nextPath={`/d/${slug}`} initialEmail={guestEmail} autoSendOtp onAuthenticated={(user) => { setAuthUser(user); setStep(3); }} />
        </div>
      )}

      {!isPostOnboarding && step === 3 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-sm text-emerald-800">
            Sesión verificada como <span className="font-semibold">{authUser?.email ?? guestEmail}</span>.
          </div>
          <GuestPaymentFlow
            id={deposit.id} amount={deposit.amount} currency={deposit.currency} status={deposit.status}
            reviewDeadlineAt={deposit.reviewDeadlineAt} propertyName={property.name} guestName={guestName || deposit.guestName}
            fundTxHash={deposit.escrowRecord?.fundTxHash} releaseTxHash={deposit.escrowRecord?.releaseTxHash}
            onFunded={(updated) => setDeposit((prev) => prev ? {
              ...prev, status: updated.status, reviewDeadlineAt: updated.reviewDeadlineAt ?? prev.reviewDeadlineAt,
              escrowRecord: { fundTxHash: updated.fundTxHash ?? prev.escrowRecord?.fundTxHash ?? null, releaseTxHash: updated.releaseTxHash ?? prev.escrowRecord?.releaseTxHash ?? null },
            } : prev)}
          />
        </div>
      )}
    </div>
  );
}
