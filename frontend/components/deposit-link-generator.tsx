"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { isSupportedEscrowCurrency, SUPPORTED_ESCROW_CURRENCY } from "@/lib/escrow-currency";
import type { PropertyDto } from "@/server/properties/service";

interface CreatedDeposit {
  id: string;
  publicSlug: string;
  status: string;
  amount: string | number;
  currency: string;
}
const INPUT =
  "mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

export function DepositLinkGenerator() {
  const [properties, setProperties] = useState<PropertyDto[]>([]);
  const [form, setForm] = useState({
    propertyId: "",
    checkInAt: "",
    checkoutAt: "",
    amount: "",
    reservationCode: "",
    guestName: "",
    guestEmail: "",
  });
  const [loadingProps, setLoadingProps] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [created, setCreated] = useState<{ deposit: CreatedDeposit; publicUrl: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const selectProperty = useCallback((id: string, list: PropertyDto[]) => {
    const prop = list.find((p) => p.id === id);
    setForm((f) => ({
      ...f,
      propertyId: id,
      amount: prop?.defaultDepositAmount != null ? String(prop.defaultDepositAmount) : f.amount,
    }));
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/properties")
      .then(async (res) => ({
        ok: res.ok,
        data: (await res.json()) as { properties?: PropertyDto[]; error?: string },
      }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) return setError(data.error ?? "No pudimos cargar tus propiedades.");
        const list = data.properties ?? [];
        setProperties(list);
        if (list[0]) selectProperty(list[0].id, list);
      })
      .catch(() => active && setError("Error de conexión al cargar propiedades."))
      .finally(() => active && setLoadingProps(false));
    return () => {
      active = false;
    };
  }, [selectProperty]);

  const refreshStatus = useCallback(async () => {
    if (!created) return;
    const res = await fetch("/api/deposits").catch(() => null);
    if (!res?.ok) return;
    const found = ((await res.json()) as { deposits?: CreatedDeposit[] }).deposits?.find(
      (d) => d.id === created.deposit.id,
    );
    if (found)
      setCreated((prev) =>
        prev ? { ...prev, deposit: { ...prev.deposit, status: found.status } } : prev,
      );
  }, [created]);

  useEffect(() => {
    if (!created) return;
    const timer = setInterval(() => void refreshStatus(), 8000);
    return () => clearInterval(timer);
  }, [created, refreshStatus]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice("");
    try {
      const res = await fetch("/api/deposits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount),
          reservationCode: form.reservationCode.trim() || undefined,
          guestName: form.guestName.trim() || undefined,
          guestEmail: form.guestEmail.trim(),
        }),
      });
      const data = (await res.json()) as {
        deposit?: CreatedDeposit;
        publicUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.deposit || !data.publicUrl)
        return setError(data.error ?? "No pudimos generar el link de depósito.");
      setCreated({ deposit: data.deposit, publicUrl: data.publicUrl });
      setShowQr(false);
      setNotice("Link de depósito generado correctamente. Ya puedes copiarlo o compartirlo.");
    } catch {
      setError("Error de conexión al crear el depósito.");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyLink() {
    if (!created) return;
    await navigator.clipboard.writeText(created.publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const isFunded =
    created && created.deposit.status !== "PENDING_FUND" && created.deposit.status !== "DRAFT";
  const selectedProperty = properties.find((property) => property.id === form.propertyId);
  const selectedCurrency = selectedProperty?.currency ?? SUPPORTED_ESCROW_CURRENCY;
  const isCrcProperty = selectedProperty?.currency === "CRC";
  const currencySupported = selectedProperty
    ? isSupportedEscrowCurrency(selectedProperty.currency)
    : true;
  const onboardingReady = selectedProperty?.onboarding.ready ?? false;
  const waUrl = created
    ? `https://wa.me/?text=${encodeURIComponent(`Hola${form.guestName ? ` ${form.guestName}` : ""}, aquí tienes el link para completar tu depósito en garantía: ${created.publicUrl}`)}`
    : "#";
  const field = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <p role="status" className="sr-only">
        {notice}
      </p>
      <form
        onSubmit={handleSubmit}
        aria-describedby={error ? "deposit-link-error" : undefined}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
      >
        <h2 className="text-lg font-semibold text-slate-900">Datos de la reserva</h2>
        {error && (
          <p
            id="deposit-link-error"
            role="alert"
            className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {error}
          </p>
        )}
        {selectedProperty && !currencySupported && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"
          >
            <p className="font-semibold">
              {isCrcProperty
                ? "Esta propiedad usa colones (CRC) y no puede crear depósitos todavía."
                : `Esta propiedad usa ${selectedCurrency} y los depósitos requieren ${SUPPORTED_ESCROW_CURRENCY}.`}
            </p>
            <p className="mt-1 text-xs">
              {isCrcProperty
                ? `Los depósitos en garantía actualmente requieren ${SUPPORTED_ESCROW_CURRENCY} hasta que la cotización FX esté habilitada.`
                : `Cambia la moneda de la propiedad a ${SUPPORTED_ESCROW_CURRENCY} o selecciona otra propiedad habilitada para generar el depósito.`}
            </p>
            <Link
              href="/dashboard/properties"
              className="mt-2 inline-block text-xs font-medium underline"
            >
              Administrar propiedades
            </Link>
          </div>
        )}
        {selectedProperty && !onboardingReady && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
            <p className="font-semibold">Esta propiedad aún no puede generar depósitos.</p>
            <p className="mt-1 text-xs">
              Completa los documentos mínimos y la declaración jurada en requisitos de operación.
            </p>
            <Link
              href="/dashboard/onboarding"
              className="mt-2 inline-block text-xs font-medium underline"
            >
              Ir a requisitos
            </Link>
          </div>
        )}
        <label className="block text-sm font-medium text-slate-700">
          Propiedad
          <select
            className={INPUT}
            value={form.propertyId}
            disabled={loadingProps}
            onChange={(e) => selectProperty(e.target.value, properties)}
            required
          >
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.currency})
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Check-in
            <input
              type="datetime-local"
              className={INPUT}
              value={form.checkInAt}
              onChange={(e) => field("checkInAt")(e.target.value)}
              required
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Check-out
            <input
              type="datetime-local"
              className={INPUT}
              value={form.checkoutAt}
              onChange={(e) => field("checkoutAt")(e.target.value)}
              required
            />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Monto del depósito ({selectedCurrency})
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="number"
                min="1"
                step="0.01"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
                value={form.amount}
                onChange={(e) => field("amount")(e.target.value)}
                required
              />
              <span
                aria-label={`Moneda del depósito: ${selectedCurrency}`}
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"
              >
                {selectedCurrency}
              </span>
            </div>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Código de reserva (opcional)
            <input
              type="text"
              className={INPUT}
              value={form.reservationCode}
              onChange={(e) => field("reservationCode")(e.target.value)}
              placeholder="RES-1042"
            />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Nombre del huésped (opcional)
            <input
              type="text"
              className={INPUT}
              value={form.guestName}
              onChange={(e) => field("guestName")(e.target.value)}
              placeholder="Ana Pérez"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Correo del huésped
            <input
              type="email"
              className={INPUT}
              value={form.guestEmail}
              onChange={(e) => field("guestEmail")(e.target.value)}
              placeholder="huesped@correo.com"
              required
            />
          </label>
        </div>
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
          Estadías de 30 a 365 días requieren revisión manual. Las estadías mayores a 365 días están
          bloqueadas por la Ley 7527.
        </p>
        <button
          type="submit"
          disabled={
            submitting ||
            loadingProps ||
            properties.length === 0 ||
            !onboardingReady ||
            !currencySupported
          }
          className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
        >
          {submitting ? "Generando link..." : "Generar link de depósito"}
        </button>
      </form>
      {created && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-900">Link listo para compartir</h2>
            <button
              type="button"
              onClick={() => void refreshStatus()}
              aria-label={`Estado del depósito: ${isFunded ? "fondeado" : "esperando pago"}. Actualizar estado`}
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${isFunded ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${isFunded ? "bg-emerald-500" : "bg-amber-500"}`}
              />
              {isFunded ? "Fondeado" : "Esperando pago"}
            </button>
          </div>
          <p className="break-all rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-700">
            {created.publicUrl}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void copyLink()}
              className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
            >
              {copied ? "Copiado" : "Copiar link"}
            </button>
            <span role="status" className="sr-only">
              {copied ? "Link copiado al portapapeles." : ""}
            </span>
            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Enviar por WhatsApp<span className="sr-only"> (abre en una pestaña nueva)</span>
            </a>
            <button
              type="button"
              aria-expanded={showQr}
              aria-controls="deposit-qr"
              onClick={() => setShowQr((v) => !v)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {showQr ? "Ocultar QR" : "Mostrar QR"}
            </button>
          </div>
          {showQr && (
            <div
              id="deposit-qr"
              className="flex justify-center rounded-xl border border-slate-100 bg-slate-50 p-4"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(created.publicUrl)}`}
                alt="Código QR del depósito"
                width={200}
                height={200}
                className="rounded-lg"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
