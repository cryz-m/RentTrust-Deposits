"use client";
import { useEffect, useState } from "react";
import {
  buildFiscalReceiptBreakdown,
  getClaimCategoryLabel,
  resolveClaimCategory,
} from "@/lib/legal-cr";

interface DisputeCase {
  id: string;
  publicSlug: string;
  amount: string;
  currency: string;
  status: string;
  guestEmail: string;
  property?: { name: string } | null;
  host: { email: string };
  evidenceFiles: Array<{
    id: string;
    stage: string;
    originalFilename: string | null;
    notes: string | null;
  }>;
  claimsDisputes: Array<{
    id: string;
    category?: string | null;
    claimedAmount: string;
    reason: string;
    guestResponseNote: string | null;
    resolvedHostAmount?: string | null;
    resolvedGuestAmount?: string | null;
    mediatorResolutionNote?: string | null;
  }>;
}

const STATUS_LABELS: Record<string, string> = {
  DISPUTE_OPEN: "Disputa abierta",
  CLAIM_PROPOSED: "Reclamo propuesto",
  RESOLVED_SPLIT: "Split resuelto",
};

export function MediationPanel() {
  const [cases, setCases] = useState<DisputeCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hostSplits, setHostSplits] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  function applyDisputes(data: { disputes?: DisputeCase[]; error?: string }, ok: boolean) {
    if (!ok) return setError(data.error ?? "No pudimos cargar los casos en disputa.");
    const list = data.disputes ?? [];
    setCases(list);
    setHostSplits((prev) => {
      const next = { ...prev };
      for (const item of list)
        if (next[item.id] === undefined)
          next[item.id] = String(Number(item.claimsDisputes[0]?.claimedAmount ?? 0));
      return next;
    });
  }

  useEffect(() => {
    let active = true;
    fetch("/api/admin/disputes")
      .then(async (res) => ({
        ok: res.ok,
        data: (await res.json()) as { disputes?: DisputeCase[]; error?: string },
      }))
      .then(({ ok, data }) => {
        if (active) applyDisputes(data, ok);
      })
      .catch(() => {
        if (active) setError("Error de red al cargar disputas.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleResolve(item: DisputeCase) {
    const total = Number(item.amount);
    const hostAmount = Number(hostSplits[item.id] ?? 0);
    const guestAmount = Number((total - hostAmount).toFixed(6));
    const justification = (notes[item.id] ?? "").trim();
    if (!justification)
      return setError("Ingresa una justificación obligatoria para ejecutar la resolución.");
    setSubmittingId(item.id);
    setError(null);
    setNotice("");
    try {
      const res = await fetch(`/api/admin/disputes/${item.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostAmount, guestAmount, justification }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) return setError(data.error ?? "No pudimos ejecutar la resolución.");
      const reload = await fetch("/api/admin/disputes");
      applyDisputes(
        (await reload.json()) as { disputes?: DisputeCase[]; error?: string },
        reload.ok,
      );
      if (reload.ok)
        setNotice("Resolución ejecutada correctamente. Las partes recibirán la notificación.");
    } catch {
      setError("Error de red al resolver la disputa.");
    } finally {
      setSubmittingId(null);
    }
  }

  if (loading)
    return (
      <div
        role="status"
        className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600"
      >
        Cargando casos de mediación...
      </div>
    );

  return (
    <div className="space-y-4">
      <p role="status" className="sr-only">
        {notice}
      </p>
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {cases.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No hay disputas pendientes ni resueltas.
        </div>
      ) : (
        cases.map((item) => {
          const total = Number(item.amount);
          const hostVal = Number(hostSplits[item.id] ?? 0);
          const guestVal = Math.max(0, Number((total - hostVal).toFixed(2)));
          const claim = item.claimsDisputes[0];
          const claimCategory = resolveClaimCategory(claim);
          const fiscalPreview = buildFiscalReceiptBreakdown({
            depositAmount: total,
            retainedAmount:
              item.status === "RESOLVED_SPLIT"
                ? Number(claim?.resolvedHostAmount ?? 0)
                : hostVal,
            currency: item.currency,
            claimCategory,
          });
          const arrival = item.evidenceFiles.filter((f) => f.stage === "ARRIVAL_2H");
          const disputeFiles = item.evidenceFiles.filter((f) => f.stage !== "ARRIVAL_2H");
          return (
            <article
              key={item.id}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {item.property?.name ?? "Propiedad"} · {item.publicSlug}
                  </h2>
                  <p className="text-xs text-slate-600">
                    Alojamiento: {item.host.email} · Huésped: {item.guestEmail} · Total:{" "}
                    {total.toFixed(2)} {item.currency}
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                  {STATUS_LABELS[item.status] ?? item.status}
                </span>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <p className="font-semibold text-slate-800">
                    Fotos maestras / Llegada 2h ({arrival.length})
                  </p>
                  {arrival.length === 0 ? (
                    <p className="mt-1 text-slate-600">Sin archivos de llegada.</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {arrival.map((f) => (
                        <li key={f.id} className="text-slate-700">
                          • {f.originalFilename ?? f.id}
                          {f.notes ? ` — ${f.notes}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <p className="font-semibold text-slate-800">
                    Reclamo de salida / Descargo huésped ({disputeFiles.length})
                  </p>
                  {claim && (
                    <p className="mt-1 text-slate-700">
                      Reclamo [{getClaimCategoryLabel(claimCategory)}] (
                      {Number(claim.claimedAmount).toFixed(2)} {item.currency}): {claim.reason}
                    </p>
                  )}
                  {fiscalPreview.invoiceNotice && (
                    <p className="mt-1 text-slate-600">{fiscalPreview.invoiceNotice}</p>
                  )}
                  {claim?.guestResponseNote && (
                    <p className="mt-1 text-slate-700">Descargo: {claim.guestResponseNote}</p>
                  )}
                  {disputeFiles.length > 0 && (
                    <ul className="mt-1 space-y-1">
                      {disputeFiles.map((f) => (
                        <li key={f.id} className="text-slate-700">
                          • {f.originalFilename ?? f.id}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              {item.status === "RESOLVED_SPLIT" ? (
                <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  Resuelto: Alojamiento {Number(claim?.resolvedHostAmount ?? 0).toFixed(2)} ·
                  Huésped {Number(claim?.resolvedGuestAmount ?? 0).toFixed(2)} {item.currency}.{" "}
                  {claim?.mediatorResolutionNote}
                </p>
              ) : (
                <div className="space-y-3 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <label className="flex items-center gap-2">
                      Alojamiento{" "}
                      <input
                        type="number"
                        aria-label={`Monto para el alojamiento, caso ${item.publicSlug} (${item.currency})`}
                        min={0}
                        max={total}
                        step="0.01"
                        value={hostSplits[item.id] ?? "0"}
                        onChange={(e) =>
                          setHostSplits((p) => ({ ...p, [item.id]: e.target.value }))
                        }
                        className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                      />
                    </label>
                    <span>
                      + Huésped: <strong>{guestVal.toFixed(2)}</strong> = Total:{" "}
                      <strong>
                        {total.toFixed(2)} {item.currency}
                      </strong>
                    </span>
                  </div>
                  <label
                    htmlFor={`mediation-note-${item.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Justificación de la resolución
                  </label>
                  <textarea
                    id={`mediation-note-${item.id}`}
                    required
                    rows={2}
                    value={notes[item.id] ?? ""}
                    onChange={(e) => setNotes((p) => ({ ...p, [item.id]: e.target.value }))}
                    placeholder="Justificación obligatoria de la resolución..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    disabled={submittingId === item.id}
                    onClick={() => void handleResolve(item)}
                    className="min-h-[40px] rounded-xl bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {submittingId === item.id ? "Ejecutando..." : "Ejecutar resolución"}
                  </button>
                </div>
              )}
            </article>
          );
        })
      )}
    </div>
  );
}
