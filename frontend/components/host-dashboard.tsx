"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  InternalReviewResolutionCard,
  type InternalReviewClaimView,
} from "@/components/internal-review-resolution-card";
import {
  DASHBOARD_TABS,
  DEPOSITS_CHANGED_EVENT,
  formatCountdown,
  getDepositStatusMeta,
  matchesDashboardTab,
  type BadgeTone,
  type DashboardTabId,
} from "@/lib/deposit-ui";

interface DepositItem {
  id: string;
  publicSlug: string;
  guestEmail: string;
  guestName?: string | null;
  reservationCode?: string | null;
  amount: string | number;
  currency: string;
  status: string;
  checkInAt: string;
  checkoutAt: string;
  stayLengthDays?: number;
  stayReviewStatus?: string;
  reviewDeadlineAt?: string | null;
  property?: { name: string } | null;
  evidenceFiles?: Array<{ id: string; stage: string }>;
  claimsDisputes?: InternalReviewClaimView[];
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/20",
  rose: "bg-rose-50 text-rose-700 ring-rose-600/20",
  slate: "bg-slate-100 text-slate-700 ring-slate-500/20",
};

const RELEASABLE = new Set(["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW"]);
const CLAIMABLE = new Set(["CHECKED_IN", "CHECKOUT_REVIEW", "CLAIM_PROPOSED", "DISPUTE_OPEN"]);

const formatDate = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
};

const formatAmount = (amount: string | number, currency: string) => {
  const num = Number(amount);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : String(amount);
  return `$${formatted} ${currency}`;
};

export function HostDashboard() {
  const [deposits, setDeposits] = useState<DepositItem[]>([]);
  const [activeTab, setActiveTab] = useState<DashboardTabId>("checkout");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (confirmId) confirmButtonRef.current?.focus();
  }, [confirmId]);

  function cancelConfirm() {
    const previous = confirmId;
    setConfirmId(null);
    if (previous) requestAnimationFrame(() => triggerRefs.current[previous]?.focus());
  }

  function applyDeposits(list: DepositItem[]) {
    setDeposits(list);
    setError(null);
    setActiveTab((prev) => {
      if (list.some((d) => matchesDashboardTab(d.status, prev))) return prev;
      return (
        DASHBOARD_TABS.find((t) => list.some((d) => matchesDashboardTab(d.status, t.id)))?.id ??
        prev
      );
    });
  }

  useEffect(() => {
    let active = true;
    const load = () =>
      fetch("/api/deposits")
        .then(async (res) => ({
          ok: res.ok,
          data: (await res.json()) as { deposits?: DepositItem[]; error?: string },
        }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) setError(data.error ?? "No pudimos cargar tus estadías.");
        else applyDeposits(data.deposits ?? []);
      })
      .catch(() => active && setError("Error de conexión al cargar estadías."))
      .finally(() => active && setLoading(false));
    void load();
    window.addEventListener(DEPOSITS_CHANGED_EVENT, load);
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(DEPOSITS_CHANGED_EVENT, load);
    };
  }, []);

  async function handleRelease(id: string) {
    setReleasingId(id);
    setError(null);
    setNotice("");
    try {
      const res = await fetch(`/api/deposits/${id}/approve-release`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setError(data.error ?? "No pudimos liberar el depósito.");
      setConfirmId(null);
      setNotice("Depósito liberado correctamente. El huésped recibirá la devolución.");
      const listRes = await fetch("/api/deposits");
      const listData = (await listRes.json()) as { deposits?: DepositItem[] };
      if (listRes.ok) applyDeposits(listData.deposits ?? []);
    } catch {
      setError("Error de conexión al liberar el depósito.");
    } finally {
      setReleasingId(null);
    }
  }

  const visible = deposits.filter((d) => matchesDashboardTab(d.status, activeTab));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div>
          <p className="text-sm font-medium text-slate-600">Resumen de estadías</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums text-slate-900">
            {deposits.length} {deposits.length === 1 ? "depósito" : "depósitos"}
          </p>
        </div>
        <Link
          href="/dashboard/deposits/new"
          className="inline-flex min-h-[44px] items-center rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
        >
          <span aria-hidden="true">+</span> Nuevo depósito
        </Link>
      </div>

      <div
        className="flex gap-2 overflow-x-auto pb-1"
        role="group"
        aria-label="Filtrar estadías por estado"
      >
        {DASHBOARD_TABS.map((tab) => {
          const count = deposits.filter((d) => matchesDashboardTab(d.status, tab.id)).length;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setNotice("");
                setActiveTab(tab.id);
              }}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition ${selected ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${selected ? "bg-emerald-700 text-white" : "bg-slate-100 text-slate-700"}`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <p className="sr-only" role="status">
        {notice ||
          (loading
            ? ""
            : `${visible.length} ${visible.length === 1 ? "estadía visible" : "estadías visibles"} con el filtro seleccionado.`)}
      </p>
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}
      {loading ? (
        <div
          role="status"
          className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600"
        >
          Cargando estadías...
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-slate-700">No hay estadías en esta sección.</p>
          <p className="mt-1 text-xs text-slate-600">
            Crea un link de depósito para comenzar a proteger una reserva.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {visible.map((deposit) => {
            const meta = getDepositStatusMeta(deposit.status);
            const arrivalCount =
              deposit.evidenceFiles?.filter((f) => f.stage === "ARRIVAL_2H").length ?? 0;
            const countdown = formatCountdown(deposit.reviewDeadlineAt, nowMs);
            const canRelease = RELEASABLE.has(deposit.status);
            const canClaim = CLAIMABLE.has(deposit.status);
            const isConfirming = confirmId === deposit.id;
            const isReleasing = releasingId === deposit.id;

            return (
              <article
                key={deposit.id}
                aria-labelledby={`deposit-title-${deposit.id}`}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        id={`deposit-title-${deposit.id}`}
                        className="text-base font-semibold text-slate-900"
                      >
                        {deposit.property?.name ?? "Propiedad"}
                      </h2>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE_CLASSES[meta.tone]}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700">
                      {deposit.guestName
                        ? `${deposit.guestName} · ${deposit.guestEmail}`
                        : deposit.guestEmail}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>
                        {formatDate(deposit.checkInAt)} → {formatDate(deposit.checkoutAt)}
                      </span>
                      {deposit.reservationCode && <span>Reserva {deposit.reservationCode}</span>}
                      <span
                        className={
                          arrivalCount > 0 ? "font-medium text-emerald-700" : "text-slate-600"
                        }
                      >
                        {arrivalCount > 0
                          ? `Fotos de llegada: ${arrivalCount}`
                          : "Sin fotos de llegada"}
                      </span>
                      {deposit.stayReviewStatus === "PENDING_REVIEW" && (
                        <span className="font-medium text-amber-700">Estadía larga en revisión</span>
                      )}
                      {deposit.stayReviewStatus === "REJECTED" && (
                        <span className="font-medium text-rose-700">Estadía larga rechazada</span>
                      )}
                      {countdown && !matchesDashboardTab(deposit.status, "completed") && (
                        <span className="font-medium text-amber-700">{countdown}</span>
                      )}
                    </div>
                  </div>
                  <p className="text-lg font-bold tabular-nums text-slate-900">
                    {formatAmount(deposit.amount, deposit.currency)}
                  </p>
                </div>

                {(canRelease || canClaim) && (
                  <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
                    {canRelease &&
                      (isConfirming ? (
                        <>
                          <button
                            ref={confirmButtonRef}
                            type="button"
                            disabled={isReleasing}
                            onClick={() => void handleRelease(deposit.id)}
                            className="min-h-[40px] rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
                          >
                            {isReleasing ? "Liberando..." : "Confirmar devolución"}
                          </button>
                          <button
                            type="button"
                            disabled={isReleasing}
                            onClick={cancelConfirm}
                            className="min-h-[40px] rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <button
                          ref={(node) => {
                            triggerRefs.current[deposit.id] = node;
                          }}
                          type="button"
                          aria-label={`Devolver el depósito de ${deposit.property?.name ?? "la propiedad"}`}
                          onClick={() => setConfirmId(deposit.id)}
                          className="min-h-[40px] rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
                        >
                          Todo bien · Devolver depósito
                        </button>
                      ))}
                    {canClaim && (
                      <Link
                        href={`/dashboard/deposits/${deposit.id}/claim`}
                        aria-label={`Reportar daño o consumo extra en ${deposit.property?.name ?? "la propiedad"}`}
                        className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                      >
                        Reportar daño
                      </Link>
                    )}
                  </div>
                )}

                {deposit.status === "DISPUTE_OPEN" && deposit.claimsDisputes?.[0] && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <InternalReviewResolutionCard
                      depositId={deposit.id}
                      currency={deposit.currency}
                      partyRole="HOST"
                      claim={deposit.claimsDisputes[0]}
                      onUpdated={({ depositStatus, claim: patch }) =>
                        setDeposits((prev) =>
                          prev.map((item) =>
                            item.id === deposit.id
                              ? {
                                  ...item,
                                  status: depositStatus,
                                  claimsDisputes: item.claimsDisputes?.map((c, idx) =>
                                    idx === 0 ? { ...c, ...patch } : c,
                                  ),
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
