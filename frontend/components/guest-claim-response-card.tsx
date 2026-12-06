"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { formatPublicAmount } from "@/lib/deposit-ui";

export interface ClaimResponseCardProps {
  depositId: string;
  depositAmount: number;
  currency: string;
  hostEvidenceCount: number;
  claim: { id: string; claimedAmount: number; reason: string; createdAt: string };
  onResolved: (nextStatus: "RESOLVED_SPLIT" | "DISPUTE_OPEN") => void;
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function GuestClaimResponseCard({
  depositId,
  depositAmount,
  currency,
  claim,
  hostEvidenceCount,
  onResolved,
}: ClaimResponseCardProps) {
  const [disputing, setDisputing] = useState(false);
  const [note, setNote] = useState("");
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState<"ACCEPT" | "DISPUTE" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refundAmount = Math.max(0, Number((depositAmount - claim.claimedAmount).toFixed(6)));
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
      const sha256Hash = await sha256Hex(file);
      const res = await fetch("/api/evidence/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          depositRequestId: depositId,
          claimDisputeId: claim.id,
          stage: "DISPUTE_RESPONSE",
          mimeType: file.type,
          sizeBytes: file.size,
          sha256Hash,
          originalFilename: file.name,
        }),
      });
      const data = (await res.json()) as {
        evidenceId?: string;
        uploadUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.evidenceId)
        return setError(data.error ?? "No pudimos adjuntar la foto.");
      if (data.uploadUrl)
        await fetch(data.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        }).catch(() => null);
      setEvidenceIds((prev) => [...prev, data.evidenceId!]);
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
          <p className="text-xs font-semibold tracking-wider text-amber-700 uppercase">
            Cobro parcial propuesto
          </p>
          <h2 className="mt-1 text-base font-bold text-slate-900">
            Tu anfitrión propuso un ajuste en tu depósito
          </h2>
        </div>
        <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
          Plazo: {deadline}
        </span>
      </div>
      <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">{claim.reason}</p>
      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm">
        <div>
          <p className="text-xs text-slate-600">Monto a deducir</p>
          <p className="mt-0.5 font-bold text-rose-700 tabular-nums">
            {formatPublicAmount(claim.claimedAmount, currency)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-600">Recibirás de vuelta</p>
          <p className="mt-0.5 font-bold text-emerald-700 tabular-nums">
            {formatPublicAmount(refundAmount, currency)}
          </p>
        </div>
      </div>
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
          : `Aceptar y recibir ${formatPublicAmount(refundAmount, currency)} ahora`}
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
          <label className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-emerald-700 focus-within:ring-offset-2">
            {uploading
              ? "Subiendo foto..."
              : `Adjuntar foto de respaldo (opcional · ${evidenceIds.length})`}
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
