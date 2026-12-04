"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DEPOSITS_CHANGED_EVENT } from "@/lib/deposit-ui";
import type { StayRequestDto } from "@/server/stay-requests/service";

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("es-CR", { day: "numeric", month: "short", timeZone: "UTC" });

export const STAY_REQUEST_STATUS: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Pendiente", className: "bg-amber-50 text-amber-700 ring-amber-600/20" },
  APPROVED: { label: "Aprobada", className: "bg-emerald-50 text-emerald-700 ring-emerald-600/20" },
  DECLINED: { label: "Rechazada", className: "bg-slate-100 text-slate-600 ring-slate-500/20" },
  CANCELLED: { label: "Cancelada", className: "bg-slate-100 text-slate-600 ring-slate-500/20" },
};

export function StayRequestStatusBadge({ status }: { status: string }) {
  const meta = STAY_REQUEST_STATUS[status] ?? STAY_REQUEST_STATUS.PENDING;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${meta.className}`}>{meta.label}</span>;
}

/** Host view: incoming requests from the public catalog, approve (creates the /d/ link) or decline. */
export function StayRequestsPanel() {
  const [requests, setRequests] = useState<StayRequestDto[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/stay-requests?scope=host")
      .then(async (res) => (res.ok ? ((await res.json()) as { requests: StayRequestDto[] }).requests : []))
      .then((list) => active && setRequests(list))
      .catch(() => undefined)
      .finally(() => active && setLoaded(true));
    return () => { active = false; };
  }, []);

  async function decide(request: StayRequestDto, action: "approve" | "decline") {
    setBusyId(request.id); setError(null);
    try {
      const raw = amounts[request.id] ?? (request.property.defaultDepositAmount != null ? String(request.property.defaultDepositAmount) : "");
      const res = await fetch(`/api/stay-requests/${request.id}/${action}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "approve" && raw.trim() ? { amount: Number(raw) } : {}),
      });
      const data = (await res.json().catch(() => ({}))) as { request?: StayRequestDto; error?: string };
      if (!res.ok || !data.request) {
        return setError(data.error === "Deposit amount is required." ? "Indica el monto del depósito para aprobar." : "No pudimos actualizar la solicitud. Intenta de nuevo.");
      }
      setRequests((prev) => prev.map((r) => (r.id === data.request!.id ? data.request! : r)));
      if (action === "approve") window.dispatchEvent(new Event(DEPOSITS_CHANGED_EVENT));
    } catch {
      setError("Error de conexión. Intenta de nuevo.");
    } finally {
      setBusyId(null);
    }
  }

  if (!loaded || requests.length === 0) return null;
  const pending = requests.filter((r) => r.status === "PENDING");
  const visible = [...pending, ...requests.filter((r) => r.status !== "PENDING").slice(0, 5)];

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-slate-900">Solicitudes del catálogo</h2>
        {pending.length > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">{pending.length} por revisar</span>}
      </div>
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
      <ul className="divide-y divide-slate-100">
        {visible.map((r) => (
          <li key={r.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">{r.guestName ?? r.guestEmail} · {r.property.name}</p>
                <p className="text-xs text-slate-500">{fmtDate(r.checkInAt)} – {fmtDate(r.checkoutAt)} · {r.guestEmail}{r.guestPhone ? ` · ${r.guestPhone}` : ""}</p>
                {r.message && <p className="mt-1 text-xs text-slate-600">“{r.message}”</p>}
              </div>
              <StayRequestStatusBadge status={r.status} />
            </div>
            {r.status === "PENDING" && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  Depósito ({r.property.currency})
                  <input
                    type="number" min="1" step="0.01" aria-label="Monto del depósito"
                    value={amounts[r.id] ?? (r.property.defaultDepositAmount != null ? String(r.property.defaultDepositAmount) : "")}
                    onChange={(e) => setAmounts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    className="min-h-[36px] w-24 rounded-lg border border-slate-200 px-2 text-sm text-slate-900 outline-none focus:border-emerald-600"
                  />
                </label>
                <button type="button" disabled={busyId === r.id} onClick={() => decide(r, "approve")} className="min-h-[36px] rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60">
                  {busyId === r.id ? "Procesando..." : "Aprobar y enviar link"}
                </button>
                <button type="button" disabled={busyId === r.id} onClick={() => decide(r, "decline")} className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-60">
                  Rechazar
                </button>
              </div>
            )}
            {r.depositSlug && (
              <Link href={`/d/${r.depositSlug}`} target="_blank" className="inline-block text-xs font-semibold text-emerald-700 hover:text-emerald-800">
                Link del huésped: /d/{r.depositSlug}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
