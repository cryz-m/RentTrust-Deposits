"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { uploadEvidenceFile } from "@/lib/evidence-upload";
import {
  CLAIM_CATEGORIES,
  CLAIM_CATEGORY_LABELS,
  buildFiscalReceiptBreakdown,
  type ClaimCategory,
} from "@/lib/legal-cr";

const CATEGORIES: ReadonlyArray<{ id: ClaimCategory; label: string }> = CLAIM_CATEGORIES.map(
  (id) => ({ id, label: CLAIM_CATEGORY_LABELS[id] }),
);
const INPUT =
  "mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

export function ClaimForm({ depositId }: { depositId: string }) {
  const [category, setCategory] = useState<ClaimCategory>("DAMAGE");
  const [amountInput, setAmountInput] = useState("");
  const [reason, setReason] = useState("");
  const [depositAmount, setDepositAmount] = useState<number | null>(null);
  const [currency, setCurrency] = useState("USDC");
  const [files, setFiles] = useState<Array<{ id: string; name: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    claimedAmount: number;
    guestRefundAmount: number;
  } | null>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (submitted) successHeadingRef.current?.focus();
  }, [submitted]);

  useEffect(() => {
    let active = true;
    fetch("/api/deposits")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            deposits?: Array<{ id: string; amount: string | number; currency: string }>;
          } | null,
        ) => {
          const match = data?.deposits?.find((d) => d.id === depositId);
          if (active && match) {
            setDepositAmount(Number(match.amount));
            setCurrency(match.currency || "USDC");
          }
        },
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [depositId]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadEvidenceFile(file, {
        depositRequestId: depositId,
        stage: "CHECKOUT_CLAIM",
      });
      if (!uploaded.ok) return setError(uploaded.error);
      setFiles((prev) => [...prev, { id: uploaded.evidenceId, name: file.name }]);
    } catch {
      setError("Error al subir el archivo de evidencia.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  const retained = Number(amountInput) || 0;
  const refund =
    depositAmount != null ? Math.max(0, Number((depositAmount - retained).toFixed(2))) : null;
  const validAmount = retained > 0 && (depositAmount == null || retained <= depositAmount);
  const fiscalPreview = buildFiscalReceiptBreakdown({
    depositAmount: depositAmount ?? retained,
    retainedAmount: retained > 0 ? retained : 0,
    currency,
    claimCategory: category,
  });

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validAmount || files.length === 0 || !reason.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/deposits/${depositId}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          claimedAmount: retained,
          reason: reason.trim(),
          evidenceFileIds: files.map((f) => f.id),
        }),
      });
      const data = (await res.json()) as {
        breakdown?: { claimedAmount: number; guestRefundAmount: number };
        error?: string;
      };
      if (!res.ok || !data.breakdown)
        return setError(data.error ?? "No pudimos enviar el reporte.");
      setSubmitted(data.breakdown);
    } catch {
      setError("Error de conexión al enviar el reporte.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div className="max-w-xl space-y-4 rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs">
        <h2 ref={successHeadingRef} tabIndex={-1} className="text-lg font-semibold text-slate-900">
          Reporte enviado al huésped
        </h2>
        <p className="text-sm text-slate-600">
          La liberación automática quedó pausada mientras se resuelve la retención parcial.
        </p>
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
          <div>
            <span className="text-slate-600">Monto a retener</span>
            <p className="font-semibold text-slate-900">
              {submitted.claimedAmount.toFixed(2)} {currency}
            </p>
          </div>
          <div>
            <span className="text-slate-600">Monto a devolver</span>
            <p className="font-semibold text-emerald-700">
              {submitted.guestRefundAmount.toFixed(2)} {currency}
            </p>
          </div>
        </div>
        {(() => {
          const submittedFiscal = buildFiscalReceiptBreakdown({
            depositAmount: depositAmount ?? submitted.claimedAmount + submitted.guestRefundAmount,
            retainedAmount: submitted.claimedAmount,
            currency,
            claimCategory: category,
          });
          return (
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">{submittedFiscal.custodyLabel}</p>
              {submittedFiscal.invoiceNotice && <p>{submittedFiscal.invoiceNotice}</p>}
            </div>
          );
        })()}
        <Link
          href="/dashboard"
          className="inline-flex min-h-[44px] items-center rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Volver al panel
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-describedby={error ? "claim-error" : undefined}
      className="max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      {error && (
        <p
          id="claim-error"
          role="alert"
          className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      <fieldset>
        <legend className="block text-sm font-medium text-slate-700">Categoría</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={category === c.id}
              onClick={() => setCategory(c.id)}
              className={`min-h-[40px] rounded-full border px-4 text-sm font-medium transition ${category === c.id ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm font-medium text-slate-700">
        Monto parcial a retener ({currency})
        <input
          type="number"
          min="0.01"
          step="0.01"
          max={depositAmount ?? undefined}
          className={INPUT}
          value={amountInput}
          onChange={(e) => setAmountInput(e.target.value)}
          placeholder="45.00"
          required
        />
      </label>
      <div
        className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm"
        aria-live="polite"
      >
        <div>
          <span className="text-slate-600">Monto a retener</span>
          <p className="font-semibold text-slate-900">
            {retained.toFixed(2)} {currency}
          </p>
        </div>
        <div>
          <span className="text-slate-600">Monto a devolver</span>
          <p className="font-semibold text-emerald-700">
            {refund != null ? `${refund.toFixed(2)} ${currency}` : "—"}
          </p>
        </div>
      </div>
      <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
        <p className="font-medium text-slate-800">{fiscalPreview.custodyLabel}</p>
        <p>
          {fiscalPreview.invoiceNotice ??
            (category === "EXTRA_CONSUMPTION" || category === "UNPAID_RENT"
              ? `Categoría ${fiscalPreview.claimCategoryLabel}: la retención por consumo o hospedaje requiere comprobante electrónico ante Hacienda con IVA del 13%.`
              : `Categoría ${fiscalPreview.claimCategoryLabel}: retención indemnizatoria o de reposición, no de hospedaje; verifica con tu asesor fiscal si aplica comprobante electrónico.`)}
        </p>
      </div>
      <label className="block text-sm font-medium text-slate-700">
        Descripción detallada
        <textarea
          rows={3}
          className={`${INPUT} py-2.5`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Describe el daño o consumo extra encontrado tras el check-out..."
          required
        />
      </label>
      <div>
        <label className="block text-sm font-medium text-slate-700">
          Evidencia obligatoria (foto o comprobante PDF)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            aria-describedby="claim-evidence-help"
            onChange={handleFileChange}
            disabled={uploading}
            className="mt-1.5 block w-full text-sm text-slate-600 file:mr-3 file:min-h-[40px] file:rounded-xl file:border-0 file:bg-slate-100 file:px-4 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200"
          />
        </label>
        <p id="claim-evidence-help" className="mt-1.5 text-xs text-slate-600">
          Adjunta al menos un archivo para habilitar el envío.
        </p>
        {files.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-emerald-700">
            {files.map((f) => (
              <li key={f.id}>
                <span aria-hidden="true">✓ </span>
                {f.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        type="submit"
        disabled={submitting || uploading || !validAmount || !reason.trim() || files.length === 0}
        className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
      >
        {submitting
          ? "Enviando reporte..."
          : uploading
            ? "Subiendo evidencia..."
            : "Proponer retención parcial"}
      </button>
    </form>
  );
}
