"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { formatPublicAmount } from "@/lib/deposit-ui";
import { uploadEvidenceFile } from "@/lib/evidence-upload";
import {
  buildFiscalReceiptBreakdown,
  resolveClaimCategory,
  type ClaimCategory,
} from "@/lib/legal-cr";
import { computePolicySettlement, DEFAULT_PLATFORM_FEE_PERCENT } from "@/lib/fee-policy";

export interface ClaimResponseCardProps {
  depositId: string;
  depositAmount: number;
  currency: string;
  hostEvidenceCount: number;
  platformFeePercent?: number;
  claim: {
    id: string;
    category?: ClaimCategory;
    claimedAmount: number;
    reason: string;
    createdAt: string;
  };
  onResolved: (nextStatus: "RESOLVED_SPLIT" | "DISPUTE_OPEN") => void;
}

export function GuestClaimResponseCard({
  depositId,
  depositAmount,
  currency,
  claim,
  hostEvidenceCount,
  platformFeePercent = DEFAULT_PLATFORM_FEE_PERCENT,
  onResolved,
}: ClaimResponseCardProps) {
  const [disputing, setDisputing] = useState(false);
  const [note, setNote] = useState("");
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState<"ACCEPT" | "DISPUTE" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const settlement = computePolicySettlement({
    depositGross: depositAmount,
    retainedGross: claim.claimedAmount,
    platformFeePercent,
  });
  const refundNetAmount = settlement.guestNet;
  const fiscal = buildFiscalReceiptBreakdown({
    depositAmount,
    retainedAmount: claim.claimedAmount,
    currency,
    claimCategory: resolveClaimCategory(claim),
    platformFeePercent,
  });
  const deadline = new Date(
    new Date(claim.createdAt).getTime() + 48 * 3_600_000,
  ).toLocaleDateString("es-CR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadEvidenceFile(file, {
        depositRequestId: depositId,
        claimDisputeId: claim.id,
        stage: "DISPUTE_RESPONSE",
      });
      if (!uploaded.ok) return setError(uploaded.error);
      setEvidenceIds((prev) => [...prev, uploaded.evidenceId]);
    } catch {
      setError("Error de conexión al subir la foto.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function submitResponse(action: "ACCEPT" | "DISPUTE", e?: FormEvent) {
    e?.preventDefault();
    setSubmitting(action);
    setError(null);
    try {
      const res = await fetch(`/api/deposits/${encodeURIComponent(depositId)}/claim-response`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "ACCEPT" ? { action } : { action, note, evidenceFileIds: evidenceIds },
        ),
      });
      if (!res.ok)
        return setError(
          ((await res.json().catch(() => ({}))) as { error?: string }).error ??
            "No pudimos registrar tu respuesta.",
        );
      onResolved(action === "ACCEPT" ? "RESOLVED_SPLIT" : "DISPUTE_OPEN");
    } catch {
      setError("Error de conexión. Intenta nuevamente.");
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-amber-700">Cobro parcial propuesto</p>
          <h2 className="mt-1 text-base font-bold text-slate-900">
            Tu anfitrión propuso un ajuste en tu depósito
          </h2>
        </div>
        <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
          Plazo: {deadline}
        </span>
      </div>
      <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">{claim.reason}</p>
      {fiscal.invoiceNotice && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
          {fiscal.invoiceNotice}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm">
        <div>
          <p className="text-xs text-slate-600">Monto a deducir</p>
          <p className="mt-0.5 font-bold text-rose-700 tabular-nums">
            {formatPublicAmount(claim.claimedAmount, currency)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-600">Recibirás neto de vuelta</p>
          <p className="mt-0.5 font-bold text-emerald-700 tabular-nums">
            {formatPublicAmount(refundNetAmount, currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            Incluye tu 50% de comisiones ({formatPublicAmount(settlement.guestEscrowFeeShare, currency)})
          </p>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Comisiones de plataforma y red divididas 50/50 entre huésped y anfitrión. {settlement.fxNotice}
      </p>
      <p className="text-xs text-slate-600">
        Evidencia adjunta por el anfitrión:{" "}
        <span className="font-semibold text-slate-700 tabular-nums">{hostEvidenceCount}</span>{" "}
        archivo(s). Tienes 48h para responder.
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={submitting !== null}
        onClick={() => submitResponse("ACCEPT")}
        className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
      >
        {submitting === "ACCEPT"
          ? "Procesando devolución..."
          : `Aceptar y recibir ${formatPublicAmount(refundNetAmount, currency)} netos ahora`}
      </button>
      <button
        type="button"
        aria-expanded={disputing}
        aria-controls="dispute-form"
        onClick={() => setDisputing((v) => !v)}
        className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
      >
        No estoy de acuerdo · Pedir revisión
      </button>
      {disputing && (
        <form
          id="dispute-form"
          onSubmit={(e) => submitResponse("DISPUTE", e)}
          className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
        >
          <label htmlFor="dispute-note" className="block text-xs font-medium text-slate-700">
            Explica brevemente tu descargo
          </label>
          <textarea
            id="dispute-note"
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Cuéntanos brevemente tu descargo..."
            className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
          <label className="flex min-h-[44px] cursor-pointer items-center focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-slate-900 justify-center rounded-xl border border-dashed border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-emerald-700 focus-within:ring-offset-2">
            <span role="status">
            {uploading
              ? "Subiendo foto..."
              : `Adjuntar foto de respaldo (opcional · ${evidenceIds.length})`}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={handlePhotoUpload}
              className="sr-only"
            />
          </label>
          <button
            type="submit"
            disabled={submitting !== null || !note.trim()}
            className="min-h-[44px] w-full rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
          >
            {submitting === "DISPUTE" ? "Enviando descargo..." : "Enviar descargo a revisión"}
          </button>
        </form>
      )}
    </section>
  );
}
