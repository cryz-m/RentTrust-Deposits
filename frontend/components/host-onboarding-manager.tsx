"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ICT_VERIFICATION_LABELS,
  PROPERTY_DOCUMENT_LABELS,
  PROPERTY_DOCUMENT_TYPES,
  type PropertyDocumentType,
} from "@/lib/property-onboarding";
import type { PropertyDto } from "@/server/properties/service";

const INPUT = "mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

interface DocumentFormRow {
  documentNumber: string;
  documentUrl: string;
  expiresAt: string;
  status: string;
  notApplicable: boolean;
}

type DocumentFormState = Record<PropertyDocumentType, DocumentFormRow>;

const emptyRows = (): DocumentFormState =>
  Object.fromEntries(
    PROPERTY_DOCUMENT_TYPES.map((type) => [
      type,
      { documentNumber: "", documentUrl: "", expiresAt: "", status: "MISSING", notApplicable: false },
    ]),
  ) as DocumentFormState;

function buildDocumentRows(property: PropertyDto): DocumentFormState {
  const rows = emptyRows();
  for (const document of property.documents) {
    rows[document.type] = {
      documentNumber: document.documentNumber ?? "",
      documentUrl: document.documentUrl ?? "",
      expiresAt: document.expiresAt ? document.expiresAt.slice(0, 10) : "",
      status: document.status,
      notApplicable: document.status === "NOT_APPLICABLE",
    };
  }
  return rows;
}

const statusLabel = (status: string) => {
  switch (status) {
    case "VERIFIED": return "Verificado";
    case "SUBMITTED": return "Enviado";
    case "PENDING": return "Pendiente";
    case "REJECTED": return "Rechazado";
    case "EXPIRED": return "Vencido";
    case "NOT_APPLICABLE": return "No aplica";
    default: return "Faltante";
  }
};

const statusClass = (status: string, satisfied: boolean) => {
  if (satisfied) return "bg-emerald-50 text-emerald-700";
  if (status === "NOT_APPLICABLE") return "bg-slate-100 text-slate-600";
  return "bg-amber-50 text-amber-700";
};

export function HostOnboardingManager() {
  const [properties, setProperties] = useState<PropertyDto[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [documents, setDocuments] = useState<DocumentFormState>(emptyRows);
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [features, setFeatures] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function applyProperty(property: PropertyDto | undefined) {
    if (!property) return;
    setSelectedId(property.id);
    setDocuments(buildDocumentRows(property));
    setDeclarationAccepted(Boolean(property.swornDeclarationAcceptedAt));
    setFeatures(property.accessibilityFeatures.join(", "));
    setNotes(property.accessibilityNotes ?? "");
  }

  async function loadProperties() {
    const res = await fetch("/api/properties");
    const data = (await res.json().catch(() => ({}))) as { properties?: PropertyDto[]; error?: string };
    if (!res.ok) {
      setError(data.error ?? "No pudimos cargar tus propiedades.");
      return;
    }
    const list = data.properties ?? [];
    setProperties(list);
    const current = list.find((property) => property.id === selectedId) ?? list[0];
    applyProperty(current);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/properties")
      .then(async (res) => ({ ok: res.ok, data: (await res.json()) as { properties?: PropertyDto[]; error?: string } }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) return setError(data.error ?? "No pudimos cargar tus propiedades.");
        const list = data.properties ?? [];
        setProperties(list);
        applyProperty(list[0]);
      })
      .catch(() => active && setError("Error de conexión al cargar propiedades."))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  const selected = useMemo(
    () => properties.find((property) => property.id === selectedId),
    [properties, selectedId],
  );

  function updateDocument(type: PropertyDocumentType, patch: Partial<DocumentFormRow>) {
    setDocuments((prev) => ({ ...prev, [type]: { ...prev[type], ...patch } }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!selected || submitting) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    const payloadDocuments: Array<{
      type: PropertyDocumentType;
      status?: string;
      documentNumber?: string;
      documentUrl?: string;
      expiresAt?: string;
    }> = [];
    for (const type of PROPERTY_DOCUMENT_TYPES) {
      const row = documents[type];
      if (row.notApplicable) {
        if (type === "CONDO") payloadDocuments.push({ type, status: "NOT_APPLICABLE" });
        continue;
      }
      if (!row.documentNumber.trim() && !row.documentUrl.trim() && !row.expiresAt) continue;
      payloadDocuments.push({
        type,
        documentNumber: row.documentNumber.trim() || undefined,
        documentUrl: row.documentUrl.trim() || undefined,
        expiresAt: row.expiresAt || undefined,
      });
    }

    try {
      const res = await fetch(`/api/properties/${encodeURIComponent(selected.id)}/onboarding`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          declarationAccepted,
          accessibilityFeatures: features.split(",").map((item) => item.trim()).filter(Boolean),
          accessibilityNotes: notes,
          documents: payloadDocuments,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "No pudimos guardar los requisitos de operación.");
        return;
      }
      setSuccess("Requisitos guardados. Ya puedes generar enlaces si el mínimo está completo.");
      await loadProperties();
    } catch {
      setError("Error de conexión al guardar los requisitos.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Cargando requisitos...</div>;
  }
  if (properties.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
        Primero crea una propiedad en <Link href="/dashboard/properties" className="font-medium text-emerald-700 underline">Propiedades</Link>.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Requisitos de operación</h2>
            <p className="mt-1 max-w-2xl text-xs text-slate-500">
              Registra el ICT/DGT, la patente municipal, el uso de suelo, salud y bomberos. El condominio es opcional y puedes marcarlo como no aplicable.
              Sin estos documentos y la declaración jurada no se puede generar un enlace de depósito.
            </p>
          </div>
          {selected && (
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${selected.onboarding.ready ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
              {selected.onboarding.ready ? "Habilitado para depósitos" : "Onboarding incompleto"}
            </span>
          )}
        </div>

        <label className="mt-5 block text-sm font-medium text-slate-700">
          Propiedad
          <select className={INPUT} value={selectedId} onChange={(event) => applyProperty(properties.find((property) => property.id === event.target.value))}>
            {properties.map((property) => (
              <option key={property.id} value={property.id}>
                {property.name} {property.onboarding.ready ? "· habilitada" : "· incompleta"}
              </option>
            ))}
          </select>
        </label>

        {selected && (
          <div className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-xs text-slate-600 sm:grid-cols-3">
            <p>ICT/DGT: <span className="font-semibold text-slate-900">{ICT_VERIFICATION_LABELS[selected.ictVerificationStatus]}</span></p>
            <p>Declaración jurada: <span className="font-semibold text-slate-900">{selected.swornDeclarationAcceptedAt ? "Aceptada" : "Pendiente"}</span></p>
            <p>Documentos mínimos: <span className="font-semibold text-slate-900">{selected.onboarding.missingDocuments.length === 0 ? "Completos" : `${selected.onboarding.missingDocuments.length} pendientes`}</span></p>
          </div>
        )}

        {selected && !selected.onboarding.ready && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <p className="font-semibold">Falta completar:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {selected.onboarding.blockers.slice(0, 8).map((blocker) => <li key={blocker}>{blocker}</li>)}
            </ul>
          </div>
        )}
      </section>

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">Documentos</h2>
          <div className="mt-4 space-y-4">
            {PROPERTY_DOCUMENT_TYPES.map((type) => {
              const row = documents[type];
              const view = selected?.documents.find((document) => document.type === type);
              const required = type !== "CONDO";
              return (
                <div key={type} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{PROPERTY_DOCUMENT_LABELS[type]}</h3>
                      <span className="text-xs text-slate-500">{required ? "Obligatorio" : "Opcional"}</span>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusClass(row.notApplicable ? "NOT_APPLICABLE" : view?.status ?? row.status, view?.satisfied ?? false)}`}>
                      {row.notApplicable ? "No aplica" : statusLabel(view?.status ?? row.status)}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-medium text-slate-600">
                      Número o registro
                      <input className={INPUT} value={row.documentNumber} onChange={(event) => updateDocument(type, { documentNumber: event.target.value })} placeholder="Ej. 2026-001" />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      URL del documento
                      <input type="url" className={INPUT} value={row.documentUrl} onChange={(event) => updateDocument(type, { documentUrl: event.target.value })} placeholder="https://..." />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Vence (opcional)
                      <input type="date" className={INPUT} value={row.expiresAt} onChange={(event) => updateDocument(type, { expiresAt: event.target.value })} />
                    </label>
                    {!required && (
                      <label className="flex items-center gap-2 self-end text-xs text-slate-600">
                        <input
                          type="checkbox"
                          checked={row.notApplicable}
                          onChange={(event) => updateDocument(type, { notApplicable: event.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                        />
                        No aplica para esta propiedad
                      </label>
                    )}
                  </div>
                  {view?.blockers.length ? <p className="mt-2 text-xs text-amber-700">{view.blockers[0]}</p> : null}
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">Declaración jurada</h2>
          <label className="mt-3 flex items-start gap-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={declarationAccepted}
              onChange={(event) => setDeclarationAccepted(event.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
            />
            <span>
              Declaro bajo juramento que la información y los documentos aportados son veraces, que cuento con los permisos municipales y sanitarios vigentes,
              y que el alojamiento opera como hospedaje turístico de corta estancia.
            </span>
          </label>
          {selected?.swornDeclarationAcceptedAt && (
            <p className="mt-2 text-xs text-slate-500">Aceptada el {new Date(selected.swornDeclarationAcceptedAt).toLocaleDateString("es-CR")}.</p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <h2 className="text-base font-semibold text-slate-900">Accesibilidad del alojamiento</h2>
          <p className="mt-1 text-xs text-slate-500">Esta información se muestra al huésped en el enlace público del depósito.</p>
          <label className="mt-4 block text-sm font-medium text-slate-700">
            Características de accesibilidad (separadas por coma)
            <input className={INPUT} value={features} onChange={(event) => setFeatures(event.target.value)} placeholder="Rampa de acceso, ascensor, baño adaptado" />
          </label>
          <label className="mt-4 block text-sm font-medium text-slate-700">
            Notas adicionales
            <textarea className={`${INPUT} min-h-[88px] py-2.5`} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Detalles de acceso, estacionamiento accesible, etc." />
          </label>
        </section>

        {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        {success && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</p>}

        <button type="submit" disabled={submitting} className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60">
          {submitting ? "Guardando..." : "Guardar requisitos"}
        </button>
      </form>
    </div>
  );
}
