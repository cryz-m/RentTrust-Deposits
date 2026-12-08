"use client";

import { useEffect, useRef, useState } from "react";
import { formatPublicAmount } from "@/lib/deposit-ui";
import { buildFiscalReceiptBreakdown } from "@/lib/legal-cr";

type PaymentMethod = "SINPE" | "CARD";

export interface FundedDepositUpdate {
  status: string;
  reviewDeadlineAt?: string | null;
  fundTxHash?: string | null;
  releaseTxHash?: string | null;
}

export interface GuestPaymentFlowProps {
  id: string;
  amount: number;
  currency: string;
  status: string;
  reviewDeadlineAt?: string | null;
  propertyName: string;
  guestName?: string | null;
  fundTxHash?: string | null;
  releaseTxHash?: string | null;
  retainedAmount?: number;
  platformFeePercent?: number;
  onFunded?: (updated: FundedDepositUpdate) => void;
}

const PROTECTED_STATUSES = new Set(["FUNDED", "CHECKED_IN", "CHECKOUT_REVIEW", "RELEASED", "RESOLVED_SPLIT"]);
const STELLAR_TX_URL = "https://stellar.expert/explorer/testnet/tx/";
const PAYMENT_OPTIONS: ReadonlyArray<{ id: PaymentMethod; title: string; subtitle: string }> = [
  { id: "SINPE", title: "SINPE Móvil", subtitle: "Transferencia inmediata sin comisiones" },
  {
    id: "CARD",
    title: "Tarjeta de crédito o débito",
    subtitle: "Visa, Mastercard o American Express",
  },
];

const fmtRelease = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleDateString("es-CR", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Se calculará al finalizar tu estadía";

type PaymentIntentSummary = {
  id: string;
  status: string;
  expiresAt?: string | null;
  instructions?: string | null;
  checkoutUrl?: string | null;
  failureReason?: string | null;
};

type CreateIntentApiResponse = {
  paymentIntent: { id: string; status: string; expiresAt?: string | null; failureReason?: string | null };
  checkoutUrl?: string | null;
  nextStep?: { instructions?: string; checkoutUrl?: string | null; expiresAt?: string };
};

type ConfirmIntentApiResponse = {
  paymentIntent: { id: string; status: string; expiresAt?: string | null; failureReason?: string | null };
  confirmed?: boolean;
};

const INTENT_STATUS_LABELS: Record<string, string> = {
  CREATED: "Iniciando pago",
  PENDING: "Pendiente de confirmación",
  PROCESSING: "Procesando pago",
  CONFIRMED: "Pago confirmado",
  FAILED: "Pago fallido",
  EXPIRED: "Intento expirado",
  REFUNDED: "Reembolsado",
};

async function postJson<T>(
  url: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, {
    method: "POST",
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? "No pudimos completar la operación. Intenta nuevamente.");
  }
  return (await res.json()) as T;
}

export function GuestPaymentFlow({
  id,
  amount,
  currency,
  status,
  reviewDeadlineAt,
  propertyName,
  guestName,
  fundTxHash,
  releaseTxHash,
  retainedAmount = 0,
  platformFeePercent,
  onFunded,
}: GuestPaymentFlowProps) {
  const [method, setMethod] = useState<PaymentMethod>("SINPE");
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [intentSummary, setIntentSummary] = useState<PaymentIntentSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeysRef = useRef<Partial<Record<PaymentMethod, string>>>({});
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const wasProtected = useRef(PROTECTED_STATUSES.has(status));
  const isProtected = PROTECTED_STATUSES.has(status);

  useEffect(() => {
    if (isProtected && !wasProtected.current) successHeadingRef.current?.focus();
    wasProtected.current = isProtected;
  }, [isProtected]);

  const formattedAmount = formatPublicAmount(amount, currency);
  const isReleased = status === "RELEASED";
  const isResolvedSplit = status === "RESOLVED_SPLIT";
  const effectiveRetained = isResolvedSplit ? retainedAmount : 0;
  const fiscal = buildFiscalReceiptBreakdown({
    depositAmount: amount,
    retainedAmount: effectiveRetained,
    currency,
    ...(platformFeePercent !== undefined ? { platformFeePercent } : {}),
  });

  function getOrCreateIdempotencyKey(selectedMethod: PaymentMethod): string {
    const existing = idempotencyKeysRef.current[selectedMethod];
    if (existing) return existing;
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `pi_${id}_${selectedMethod}_${crypto.randomUUID()}`
        : `pi_${id}_${selectedMethod}_${Date.now()}`;
    idempotencyKeysRef.current[selectedMethod] = generated;
    return generated;
  }

  async function handlePayAndProtect() {
    setError(null);
    setProgressLabel("Preparando pago...");
    try {
      if (status === "DRAFT") {
        await postJson(`/api/deposits/${encodeURIComponent(id)}/deploy-escrow`);
      }

      const idempotencyKey = getOrCreateIdempotencyKey(method);
      const created = await postJson<CreateIntentApiResponse>(
        "/api/payments/intents",
        { depositRequestId: id, method, idempotencyKey },
        { "Idempotency-Key": idempotencyKey },
      );

      const initialSummary: PaymentIntentSummary = {
        id: created.paymentIntent.id,
        status: created.paymentIntent.status,
        expiresAt: created.nextStep?.expiresAt ?? created.paymentIntent.expiresAt ?? null,
        instructions: created.nextStep?.instructions ?? null,
        checkoutUrl: created.checkoutUrl ?? created.nextStep?.checkoutUrl ?? null,
        failureReason: created.paymentIntent.failureReason ?? null,
      };
      setIntentSummary(initialSummary);

      setProgressLabel("Confirmando pago...");
      let confirmedIntent = created.paymentIntent;
      if (confirmedIntent.status !== "CONFIRMED") {
        const confirmed = await postJson<ConfirmIntentApiResponse>(
          `/api/payments/intents/${encodeURIComponent(created.paymentIntent.id)}/confirm`,
          {},
        );
        confirmedIntent = confirmed.paymentIntent;
        setIntentSummary((prev) => ({
          ...(prev ?? initialSummary),
          status: confirmedIntent.status,
          failureReason: confirmedIntent.failureReason ?? null,
        }));
      }

      if (confirmedIntent.status !== "CONFIRMED") {
        if (confirmedIntent.status === "FAILED" || confirmedIntent.status === "EXPIRED") {
          delete idempotencyKeysRef.current[method];
        }
        throw new Error(
          confirmedIntent.failureReason ??
            "El pago aún no ha sido confirmado. Sigue las instrucciones e intenta nuevamente.",
        );
      }

      setProgressLabel("Protegiendo tu depósito...");
      const funded = await postJson<{
        deposit?: { status?: string; reviewDeadlineAt?: string | null };
        escrow?: { fundTxHash?: string | null; releaseTxHash?: string | null };
      }>(`/api/deposits/${encodeURIComponent(id)}/fund`, {
        paymentIntentId: confirmedIntent.id,
      });
      setProgressLabel("¡Listo!");
      onFunded?.({
        status: funded.deposit?.status ?? "FUNDED",
        reviewDeadlineAt: funded.deposit?.reviewDeadlineAt ?? reviewDeadlineAt ?? null,
        fundTxHash: funded.escrow?.fundTxHash ?? null,
        releaseTxHash: funded.escrow?.releaseTxHash ?? null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de conexión. Intenta nuevamente.");
      setProgressLabel(null);
    }
  }

  function handleDownloadReceipt() {
    const receiptStatus = isReleased ? "Depósito Devuelto" : isResolvedSplit ? "Depósito Liquidado" : "Depósito Protegido";
    const lines = [
      "COMPROBANTE DE DEPÓSITO DE GARANTÍA",
      `Estado: ${receiptStatus}`,
      `Propiedad: ${propertyName}`,
      `Huésped: ${guestName?.trim() || "Huésped verificado"}`,
      `Monto del depósito: ${formattedAmount}`,
      ...(isResolvedSplit ? [`Monto devuelto: ${formatPublicAmount(fiscal.refundedAmount, currency)}`, `Monto retenido: ${formatPublicAmount(fiscal.retainedAmount, currency)}`] : []),
      `Devolución automática: ${fmtRelease(reviewDeadlineAt)}`,
      `Referencia: ${id}`,
      ...(fundTxHash ? [`Tx resguardo (Stellar Testnet): ${STELLAR_TX_URL}${fundTxHash}`] : []),
      ...(releaseTxHash
        ? [`Tx devolución (Stellar Testnet): ${STELLAR_TX_URL}${releaseTxHash}`]
        : []),
      "",
      "DESGLOSE FISCAL (COSTA RICA)",
      fiscal.summaryText,
    ];
    const url = URL.createObjectURL(
      new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `comprobante-deposito-${id}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (isProtected) {
    const txLinks = [
      fundTxHash ? { label: "Transacción de resguardo", hash: fundTxHash } : null,
      releaseTxHash ? { label: "Transacción de devolución", hash: releaseTxHash } : null,
    ].filter((item): item is { label: string; hash: string } => item !== null);

    return (
      <section className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              className="h-6 w-6 text-emerald-700"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 3l7 3v6c0 4.5-3 8.2-7 9.5-4-1.3-7-5-7-9.5V6l7-3z"
              />
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 12.5l1.7 1.7 3.5-3.7" />
            </svg>
          </div>
          <div>
            <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
              {isReleased ? "Reembolso completado" : isResolvedSplit ? "Liquidación completada" : "Resguardo activo"}
            </span>
            <h2
              ref={successHeadingRef}
              tabIndex={-1}
              className="mt-1 text-lg font-bold text-slate-900"
            >
              {isReleased ? "Depósito Devuelto" : isResolvedSplit ? "Depósito Liquidado" : "Depósito Protegido"}
            </h2>
            <p className="text-sm text-slate-600">
              {isReleased
                ? `Tu depósito para ${propertyName} fue liberado sin cargos.`
                : isResolvedSplit
                  ? `Tu depósito para ${propertyName} fue liquidado (${formatPublicAmount(fiscal.refundedAmount, currency)} devueltos${fiscal.retainedAmount > 0 ? `, ${formatPublicAmount(fiscal.retainedAmount, currency)} retenidos` : ""}).`
                  : `Tu garantía para ${propertyName} está resguardada de forma segura.`}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3.5 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-slate-600">Monto reembolsable</p>
            <p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
              {formattedAmount}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-600">Devolución automática</p>
            <p className="mt-0.5 font-medium text-slate-800">{fmtRelease(reviewDeadlineAt)}</p>
          </div>
        </div>
        <p className="rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
          {fiscal.custodyLabel}.
        </p>
        <button
          type="button"
          onClick={handleDownloadReceipt}
          className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
        >
          Descargar comprobante
        </button>
        {txLinks.length > 0 && (
          <details className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <summary className="cursor-pointer font-medium text-slate-700 select-none">
              Ver comprobante técnico
            </summary>
            <div className="mt-2.5 space-y-2 border-t border-slate-200 pt-2.5">
              {txLinks.map((tx) => (
                <div key={tx.label} className="space-y-0.5">
                  <p className="font-medium text-slate-700">{tx.label}</p>
                  <a
                    href={`${STELLAR_TX_URL}${tx.hash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate font-mono text-emerald-700 underline hover:text-emerald-800"
                  >
                    {tx.hash}
                  </a>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div>
        <h2 className="text-base font-bold text-slate-900">Elige cómo proteger tu depósito</h2>
        <p className="mt-1 text-sm text-slate-600">
          Monto reembolsable:{" "}
          <span className="font-semibold text-slate-900 tabular-nums">{formattedAmount}</span>
        </p>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      {intentSummary && (
        <div
          aria-live="polite"
          className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">Estado del pago</span>
            <span className="rounded-full bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
              {INTENT_STATUS_LABELS[intentSummary.status] ?? intentSummary.status}
            </span>
          </div>
          {intentSummary.instructions && <p>{intentSummary.instructions}</p>}
          {intentSummary.checkoutUrl && (
            <a
              href={intentSummary.checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block font-semibold text-emerald-700 underline hover:text-emerald-800"
            >
              Continuar al portal de pago
            </a>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {progressLabel ?? ""}
      </p>
      <div className="space-y-2.5" role="group" aria-label="Método de pago">
        {PAYMENT_OPTIONS.map((option) => {
          const selected = method === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={selected}
              disabled={Boolean(progressLabel)}
              onClick={() => setMethod(option.id)}
              className={`flex min-h-[52px] w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition ${selected ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-600/20" : "border-slate-200 bg-white hover:border-slate-300"}`}
            >
              <span>
                <span className="block text-sm font-semibold text-slate-900">{option.title}</span>
                <span className="block text-xs text-slate-600">{option.subtitle}</span>
              </span>
              <span
                aria-hidden="true"
                className={`h-4 w-4 rounded-full border-2 ${selected ? "border-emerald-700 bg-emerald-700" : "border-slate-300"}`}
              />
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-busy={Boolean(progressLabel)}
        disabled={Boolean(progressLabel)}
        onClick={handlePayAndProtect}
        className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-70"
      >
        {progressLabel ?? "Pagar y proteger depósito"}
      </button>
    </section>
  );
}
