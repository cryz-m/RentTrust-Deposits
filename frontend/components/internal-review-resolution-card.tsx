"use client";

import { useEffect, useState, type FormEvent } from "react";
import { formatPublicAmount } from "@/lib/deposit-ui";
import { POST_CONFLICT_RAC_NOTICE, type PostConflictRacNotice } from "@/lib/legal-cr";

export interface InternalReviewClaimView {
  id: string;
  status: string;
  claimedAmount: number | string;
  reason: string;
  mediatorResolutionNote?: string | null;
  proposedHostAmount?: number | string | null;
  proposedGuestAmount?: number | string | null;
  proposedResolutionAt?: string | Date | null;
  hostResolutionConsentAt?: string | Date | null;
  guestResolutionConsentAt?: string | Date | null;
  appealDeadlineAt?: string | Date | null;
  appealedAt?: string | Date | null;
  appealReason?: string | null;
}

export interface InternalReviewResolutionCardProps {
  depositId: string;
  currency: string;
  partyRole: "HOST" | "GUEST";
  claim: InternalReviewClaimView;
  onUpdated?: (patch: {
    depositStatus: string;
    claim: Partial<InternalReviewClaimView>;
  }) => void;
}

const fmtDateTime = (value: string | Date | null | undefined) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString("es-CR", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
};

export function InternalReviewResolutionCard({
  depositId,
  currency,
  partyRole,
  claim,
  onUpdated,
}: InternalReviewResolutionCardProps) {
  const [appealing, setAppealing] = useState(false);
  const [appealReason, setAppealReason] = useState("");
  const [submitting, setSubmitting] = useState<"CONSENT" | "APPEAL" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [racNotice, setRacNotice] = useState<PostConflictRacNotice | null>(
    claim.status === "APPEALED" || claim.appealedAt ? POST_CONFLICT_RAC_NOTICE : null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const isAppealed = claim.status === "APPEALED" || Boolean(claim.appealedAt);
  const hasProposal =
    claim.status === "PROPOSED_RESOLUTION" &&
    claim.proposedHostAmount != null &&
    claim.proposedGuestAmount != null;
  const hostConsented = Boolean(claim.hostResolutionConsentAt);
  const guestConsented = Boolean(claim.guestResolutionConsentAt);
  const currentPartyConsented = partyRole === "HOST" ? hostConsented : guestConsented;
  const appealDeadlineFormatted = fmtDateTime(claim.appealDeadlineAt);
  const appealDeadlineExpired = Boolean(
    claim.appealDeadlineAt && nowMs > new Date(claim.appealDeadlineAt).getTime(),
  );

  async function handleConsent() {
    setSubmitting("CONSENT");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/deposits/${encodeURIComponent(depositId)}/resolution-consent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        executed?: boolean;
        bothConsented?: boolean;
        claim?: Partial<InternalReviewClaimView>;
      };
      if (!res.ok) {
        return setError(data.error ?? "No pudimos registrar tu consentimiento.");
      }
      if (data.executed) {
        setNotice("Consentimiento bilateral completo. La liquidación on-chain fue ejecutada.");
      } else {
        setNotice(
          "Consentimiento registrado. Falta la confirmación de la otra parte para ejecutar la liquidación.",
        );
      }
      onUpdated?.({
        depositStatus: data.executed ? "RESOLVED_SPLIT" : "DISPUTE_OPEN",
        claim: data.claim ?? {
          ...(partyRole === "HOST"
            ? { hostResolutionConsentAt: new Date().toISOString() }
            : { guestResolutionConsentAt: new Date().toISOString() }),
        },
      });
    } catch {
      setError("Error de conexión al registrar tu consentimiento.");
    } finally {
      setSubmitting(null);
    }
  }

  async function handleAppeal(e: FormEvent) {
    e.preventDefault();
    const trimmed = appealReason.trim();
    if (!trimmed) {
      return setError("Debes ingresar un motivo escrito para apelar la propuesta.");
    }
    setSubmitting("APPEAL");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/deposits/${encodeURIComponent(depositId)}/resolution-appeal`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: trimmed }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        claim?: Partial<InternalReviewClaimView>;
        racNotice?: PostConflictRacNotice;
      };
      if (!res.ok) {
        return setError(data.error ?? "No pudimos registrar la apelación.");
      }
      setAppealing(false);
      setRacNotice(data.racNotice ?? POST_CONFLICT_RAC_NOTICE);
      setNotice("Apelación registrada. Los fondos permanecen en resguardo sin liquidación unilateral.");
      onUpdated?.({
        depositStatus: "DISPUTE_OPEN",
        claim: data.claim ?? {
          status: "APPEALED",
          appealedAt: new Date().toISOString(),
          appealReason: trimmed,
        },
      });
    } catch {
      setError("Error de conexión al enviar la apelación.");
    } finally {
      setSubmitting(null);
    }
  }

  if (isAppealed) {
    const activeRac = racNotice ?? POST_CONFLICT_RAC_NOTICE;
    return (
      <section className="space-y-3 rounded-2xl border border-rose-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-rose-700">
              Revisión interna apelada
            </p>
            <h3 className="text-base font-bold text-slate-900">
              Depósito bloqueado en custodia (DISPUTE_OPEN)
            </h3>
          </div>
          {claim.appealedAt && (
            <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-800">
              Apelado: {fmtDateTime(claim.appealedAt)}
            </span>
          )}
        </div>
        {claim.appealReason && (
          <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
            <span className="font-semibold text-slate-900">Motivo de apelación:</span>{" "}
            {claim.appealReason}
          </p>
        )}
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
          <p className="font-semibold">
            {activeRac.title} · {activeRac.leyRef}
          </p>
          <p className="mt-1">{activeRac.summary}</p>
          <p className="mt-1 text-amber-900/80">{activeRac.designatedCenterNotice}</p>
        </div>
      </section>
    );
  }

  if (!hasProposal) {
    return (
      <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Revisión interna en curso
        </p>
        <p className="text-sm text-slate-700">
          Un revisor interno asignado está evaluando la evidencia de ambas partes. Cuando emita una
          propuesta justificada, tanto el alojamiento como el huésped deberán consentirla o podrán
          apelar en un plazo de 72 horas.
        </p>
      </section>
    );
  }

  const hostAmount = Number(claim.proposedHostAmount ?? 0);
  const guestAmount = Number(claim.proposedGuestAmount ?? 0);

  return (
    <section className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
            Propuesta de revisión interna
          </p>
          <h3 className="mt-0.5 text-base font-bold text-slate-900">
            Requiere consentimiento bilateral antes de mover fondos
          </h3>
        </div>
        {appealDeadlineFormatted && (
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
            Plazo para apelar: {appealDeadlineFormatted}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm">
        <div>
          <p className="text-xs text-slate-600">Para el alojamiento</p>
          <p className="mt-0.5 font-bold tabular-nums text-slate-900">
            {formatPublicAmount(hostAmount, currency)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-600">Devolución al huésped</p>
          <p className="mt-0.5 font-bold tabular-nums text-emerald-700">
            {formatPublicAmount(guestAmount, currency)}
          </p>
        </div>
      </div>

      {claim.mediatorResolutionNote && (
        <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
          <p className="text-xs font-semibold text-slate-800">Justificación del revisor interno</p>
          <p className="mt-1">{claim.mediatorResolutionNote}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-xs">
        <span
          className={`rounded-full px-2.5 py-1 font-medium ${hostConsented ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
        >
          Alojamiento: {hostConsented ? "Consentido" : "Pendiente"}
        </span>
        <span
          className={`rounded-full px-2.5 py-1 font-medium ${guestConsented ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
        >
          Huésped: {guestConsented ? "Consentido" : "Pendiente"}
        </span>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
        >
          {notice}
        </p>
      )}

      <div className="flex flex-col gap-2.5 sm:flex-row">
        <button
          type="button"
          disabled={currentPartyConsented || submitting !== null}
          onClick={() => void handleConsent()}
          className="min-h-[44px] flex-1 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
        >
          {submitting === "CONSENT"
            ? "Registrando consentimiento..."
            : currentPartyConsented
              ? "Ya diste tu consentimiento"
              : "Aceptar y consentir propuesta"}
        </button>
        {!appealDeadlineExpired && (
          <button
            type="button"
            aria-expanded={appealing}
            aria-controls={`appeal-form-${depositId}`}
            disabled={submitting !== null}
            onClick={() => setAppealing((prev) => !prev)}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            Apelar propuesta
          </button>
        )}
      </div>

      {appealing && !appealDeadlineExpired && (
        <form
          id={`appeal-form-${depositId}`}
          onSubmit={(e) => void handleAppeal(e)}
          className="space-y-3 border-t border-slate-100 pt-3"
        >
          <label
            htmlFor={`appeal-reason-${depositId}`}
            className="block text-xs font-medium text-slate-700"
          >
            Motivo escrito de la apelación (obligatorio)
          </label>
          <textarea
            id={`appeal-reason-${depositId}`}
            required
            rows={3}
            value={appealReason}
            onChange={(e) => setAppealReason(e.target.value)}
            placeholder="Explica por qué objetas la propuesta de revisión interna..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <p className="text-xs text-slate-600">
            Al apelar, la liquidación on-chain queda bloqueada y se habilita la vía voluntaria RAC
            conforme a la Ley N.º 7727.
          </p>
          <button
            type="submit"
            disabled={submitting !== null}
            className="min-h-[40px] rounded-xl bg-rose-700 px-4 text-sm font-semibold text-white transition hover:bg-rose-800 disabled:opacity-60"
          >
            {submitting === "APPEAL" ? "Enviando apelación..." : "Confirmar apelación"}
          </button>
        </form>
      )}
    </section>
  );
}
