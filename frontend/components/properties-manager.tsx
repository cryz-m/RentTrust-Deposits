"use client";

import { PROPERTY_TYPE_LABELS } from "@/lib/property-ui";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { PropertyCurrency, PropertyDto, PropertyType } from "@/server/properties/service";

const TYPE_LABELS: Record<PropertyType, string> = PROPERTY_TYPE_LABELS as Record<
  PropertyType,
  string
>;
const TYPE_WINDOWS: Record<Exclude<PropertyType, "OTHER">, number> = {
  HOTEL: 12,
  AIRBNB: 48,
  VACATION_RENTAL: 24,
};
const CONCEPT_OPTIONS = ["Daños", "Minibar", "Llaves", "Limpieza extrema"] as const;
const INPUT_CLASS =
  "mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

export function PropertiesManager() {
  const [properties, setProperties] = useState<PropertyDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<Exclude<PropertyType, "OTHER">>("AIRBNB");
  const [currency, setCurrency] = useState<Exclude<PropertyCurrency, "USDC">>("USD");
  const [depositAmount, setDepositAmount] = useState("");
  const [reviewWindowHours, setReviewWindowHours] = useState(48);
  const [concepts, setConcepts] = useState<string[]>(["Daños", "Llaves"]);
  const [photoUrl, setPhotoUrl] = useState("");
  const [masterPhotoUrl, setMasterPhotoUrl] = useState("");
  const [address, setAddress] = useState("");
  const [summary, setSummary] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [accessibilityFeatures, setAccessibilityFeatures] = useState("");
  const [accessibilityNotes, setAccessibilityNotes] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/properties")
      .then(async (res) => ({
        ok: res.ok,
        data: (await res.json()) as { properties?: PropertyDto[]; error?: string },
      }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) setError(data.error ?? "No pudimos cargar tus propiedades.");
        else setProperties(data.properties ?? []);
      })
      .catch(() => active && setError("Error de conexión al cargar propiedades."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice("");
    const metadata = {
      ...(summary.trim() ? { summary: summary.trim() } : {}),
      ...(photoUrl.trim() ? { photoUrl: photoUrl.trim() } : {}),
      ...(concepts.length > 0 ? { coveredConcepts: concepts } : {}),
      ...(masterPhotoUrl.trim() ? { masterItemPhotos: [masterPhotoUrl.trim()] } : {}),
    };
    try {
      const res = await fetch("/api/properties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          type,
          currency,
          address,
          defaultDepositAmount: depositAmount.trim() === "" ? null : Number(depositAmount),
          reviewWindowHours,
          metadata,
          accessibilityFeatures: accessibilityFeatures
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
          accessibilityNotes,
        }),
      });
      const data = (await res.json()) as { property?: PropertyDto; error?: string };
      if (!res.ok || !data.property)
        return setError(data.error ?? "No pudimos crear la propiedad.");
      const created = isPublic ? await setPublic(data.property.id, true) : data.property;
      setProperties((prev) => [created ?? data.property!, ...prev]);
      setAddress("");
      setSummary("");
      setNotice(`Propiedad ${data.property.name} creada correctamente.`);
      setName("");
      setDepositAmount("");
      setPhotoUrl("");
      setMasterPhotoUrl("");
      setAccessibilityFeatures("");
      setAccessibilityNotes("");
    } catch {
      setError("Error de conexión al guardar la propiedad.");
    } finally {
      setSubmitting(false);
    }
  }

  async function setPublic(id: string, value: boolean): Promise<PropertyDto | null> {
    const res = await fetch(`/api/properties/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isPublic: value }) });
    const data = (await res.json().catch(() => ({}))) as { property?: PropertyDto; error?: string };
    if (!res.ok || !data.property) {
      setError(data.error ?? "No pudimos actualizar la visibilidad en el catálogo.");
      return null;
    }
    return data.property;
  }

  async function handleTogglePublic(property: PropertyDto) {
    setBusyId(property.id);
    setError(null);
    try {
      const updated = await setPublic(property.id, !property.isPublic);
      if (updated) setProperties((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch {
      setError("Error de conexión al actualizar la propiedad.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeactivate(id: string) {
    const property = properties.find((item) => item.id === id);
    setBusyId(id);
    setError(null);
    setNotice("");
    try {
      const res = await fetch(`/api/properties/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        return setError(data.error ?? "No pudimos desactivar la propiedad.");
      }
      setProperties((prev) => prev.filter((item) => item.id !== id));
      setNotice(`Propiedad ${property?.name ?? "la propiedad"} desactivada correctamente.`);
    } catch {
      setError("Error de conexión al desactivar la propiedad.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <p role="status" className="sr-only">
        {notice}
      </p>
      <section className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <h2 className="text-base font-semibold text-slate-900">Nueva propiedad</h2>
        <p className="mt-1 text-xs text-slate-600">
          Define reglas predeterminadas para agilizar tus depósitos.
        </p>
        {error && (
          <p
            id="property-form-error"
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {error}
          </p>
        )}
        <form
          onSubmit={handleCreate}
          aria-describedby={error ? "property-form-error" : undefined}
          className="mt-4 space-y-4"
        >
          <label className="block text-sm font-medium text-slate-700">
            Nombre
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Villa Tamarindo"
              className={INPUT_CLASS}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium text-slate-700">
              Tipo
              <select
                value={type}
                onChange={(e) => {
                  const next = e.target.value as Exclude<PropertyType, "OTHER">;
                  setType(next);
                  setReviewWindowHours(TYPE_WINDOWS[next]);
                }}
                className={INPUT_CLASS}
              >
                {(["HOTEL", "AIRBNB", "VACATION_RENTAL"] as const).map((opt) => (
                  <option key={opt} value={opt}>
                    {TYPE_LABELS[opt]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Moneda
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Exclude<PropertyCurrency, "USDC">)}
                className={INPUT_CLASS}
              >
                <option value="USD">USD</option>
                <option value="CRC">CRC</option>
              </select>
            </label>
          </div>
          <label className="block text-sm font-medium text-slate-700">
            Depósito sugerido
            <input
              type="number"
              min="0"
              step="0.01"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              placeholder="250"
              className={INPUT_CLASS}
            />
          </label>
          <fieldset>
            <legend className="block text-sm font-medium text-slate-700">
              Ventana de revisión
            </legend>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {([12, 24, 48] as const).map((hours) => (
                <button
                  key={hours}
                  type="button"
                  aria-pressed={reviewWindowHours === hours}
                  onClick={() => setReviewWindowHours(hours)}
                  className={`min-h-[40px] rounded-xl border text-sm font-medium transition ${reviewWindowHours === hours ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
                >
                  {hours} horas
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="block text-sm font-medium text-slate-700">
              Conceptos cubiertos
            </legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {CONCEPT_OPTIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={concepts.includes(c)}
                  onClick={() =>
                    setConcepts((prev) =>
                      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
                    )
                  }
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${concepts.includes(c) ? "border-emerald-600 bg-emerald-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
                >
                  {c}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-medium text-slate-700">
            Zona o dirección (opcional)
            <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Ej. Tamarindo, Guanacaste" className={INPUT_CLASS} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Descripción para huéspedes (opcional)
            <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Qué hace especial a tu alojamiento" className={`${INPUT_CLASS} py-2.5`} />
          </label>
          <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600" />
            <span>Publicar en el catálogo para que huéspedes puedan enviarte solicitudes</span>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            URL de foto principal (opcional)
            <input
              type="url"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="https://..."
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            URL de inventario maestro (opcional)
            <input
              type="url"
              value={masterPhotoUrl}
              onChange={(e) => setMasterPhotoUrl(e.target.value)}
              placeholder="https://..."
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Accesibilidad (características separadas por coma)
            <input
              type="text"
              value={accessibilityFeatures}
              onChange={(e) => setAccessibilityFeatures(e.target.value)}
              placeholder="Rampa de acceso, baño adaptado"
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Notas de accesibilidad (opcional)
            <textarea
              value={accessibilityNotes}
              onChange={(e) => setAccessibilityNotes(e.target.value)}
              placeholder="Detalles de acceso para el huésped"
              className={`${INPUT_CLASS} min-h-[80px] py-2.5`}
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
          >
            {submitting ? "Guardando..." : "Guardar propiedad"}
          </button>
        </form>
      </section>

      <section aria-labelledby="properties-list-heading" className="space-y-3">
        <h2 id="properties-list-heading" className="sr-only">
          Propiedades registradas
        </h2>
        {loading ? (
          <div
            role="status"
            className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600"
          >
            Cargando propiedades...
          </div>
        ) : properties.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
            Aún no tienes propiedades activas. Crea la primera para usarla en nuevos depósitos.
          </div>
        ) : (
          properties.map((property) => (
            <article
              key={property.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">{property.name}</h3>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {TYPE_LABELS[property.type]}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    Depósito sugerido:{" "}
                    <span className="font-medium text-slate-900 tabular-nums">
                      {property.defaultDepositAmount === null
                        ? "Sin monto fijo"
                        : `${property.currency} ${property.defaultDepositAmount.toLocaleString("es-CR", { maximumFractionDigits: 2 })}`}
                    </span>{" "}
                    · Revisión:{" "}
                    <span className="font-medium text-slate-900">
                      {property.reviewWindowHours}h
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${property.onboarding.ready ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                      {property.onboarding.ready ? "Requisitos completos" : "Requisitos pendientes"}
                    </span>
                    <Link href="/dashboard/onboarding" className="text-xs font-medium text-emerald-700 underline">
                      {property.onboarding.ready ? "Ver requisitos" : "Completar requisitos"}
                    </Link>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {property.isPublic && (
                    <a
                      href={`/propiedades/${property.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[36px] items-center rounded-xl px-2 text-xs font-medium text-emerald-700 hover:text-emerald-800"
                    >
                      Ver en catálogo
                    </a>
                  )}
                  <button
                    type="button"
                    aria-label={
                      property.isPublic
                        ? `Ocultar ${property.name} del catálogo`
                        : `Publicar ${property.name} en el catálogo`
                    }
                    aria-pressed={property.isPublic}
                    onClick={() => handleTogglePublic(property)}
                    disabled={busyId === property.id}
                    className={`min-h-[36px] rounded-xl border px-3 text-xs font-medium transition disabled:opacity-60 ${property.isPublic ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                  >
                    {property.isPublic ? "Publicada · Ocultar" : "Publicar en catálogo"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Desactivar ${property.name}`}
                    onClick={() => handleDeactivate(property.id)}
                    disabled={busyId === property.id}
                    className="min-h-[36px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
                  >
                    {busyId === property.id ? "Desactivando..." : "Desactivar"}
                  </button>
                </div>
              </div>
              {property.metadata.coveredConcepts &&
                property.metadata.coveredConcepts.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {property.metadata.coveredConcepts.map((c) => (
                      <span
                        key={c}
                        className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                )}
              {(property.metadata.photoUrl ||
                (property.metadata.masterItemPhotos?.length ?? 0) > 0) && (
                <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
                  {property.metadata.photoUrl && (
                    <a
                      href={property.metadata.photoUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Ver foto principal de ${property.name} (abre en una pestaña nueva)`}
                      className="underline underline-offset-2 hover:text-slate-900"
                    >
                      Ver foto principal
                    </a>
                  )}
                  {property.metadata.masterItemPhotos?.[0] && (
                    <a
                      href={property.metadata.masterItemPhotos[0]}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Ver inventario maestro de ${property.name} (abre en una pestaña nueva)`}
                      className="underline underline-offset-2 hover:text-slate-900"
                    >
                      Ver inventario maestro
                    </a>
                  )}
                </div>
              )}
            </article>
          ))
        )}
      </section>
    </div>
  );
}
