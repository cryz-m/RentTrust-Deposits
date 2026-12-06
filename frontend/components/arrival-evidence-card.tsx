"use client";

import { useEffect, useState, type ChangeEvent } from "react";

export interface ArrivalEvidenceItem {
  id: string;
  originalFilename: string | null;
  notes: string | null;
  createdAt?: string;
}

interface ArrivalEvidenceCardProps {
  depositId: string;
  status: string;
  checkInAt: string;
  checkedInAt?: string | null;
  arrivalEvidenceEndsAt?: string | null;
  windowHours?: number;
  initialItems?: ArrivalEvidenceItem[];
}

function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function ArrivalEvidenceCard({
  depositId,
  status,
  checkInAt,
  checkedInAt,
  arrivalEvidenceEndsAt,
  windowHours = 2,
  initialItems = [],
}: ArrivalEvidenceCardProps) {
  const [items, setItems] = useState<ArrivalEvidenceItem[]>(initialItems);
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [endsAtOverride, setEndsAtOverride] = useState<string | null>(
    arrivalEvidenceEndsAt ?? null,
  );

  const baseMs = new Date(checkedInAt ?? checkInAt).getTime();
  const endsAtMs = endsAtOverride
    ? new Date(endsAtOverride).getTime()
    : baseMs + windowHours * 3_600_000;
  const remainingMs = Math.max(0, endsAtMs - now);
  const isExpired = remainingMs <= 0;
  const isFull = items.length >= 3;
  const canUpload = !isExpired && !isFull;

  useEffect(() => {
    if (remainingMs <= 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [remainingMs]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !canUpload) return;
    setUploading(true);
    setError(null);
    try {
      if (status === "FUNDED") {
        const res = await fetch(`/api/deposits/${encodeURIComponent(depositId)}/arrival-checkin`, {
          method: "POST",
        });
        if (res.ok) {
          const data = (await res.json()) as {
            deposit?: { arrivalEvidenceEndsAt?: string | null };
          };
          if (data.deposit?.arrivalEvidenceEndsAt)
            setEndsAtOverride(data.deposit.arrivalEvidenceEndsAt);
        }
      }
      const sha256Hash = await sha256Hex(file);
      const res = await fetch("/api/evidence/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          depositRequestId: depositId,
          stage: "ARRIVAL_2H",
          mimeType: file.type,
          sizeBytes: file.size,
          sha256Hash,
          originalFilename: file.name,
          notes: note.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        evidenceId?: string;
        uploadUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.evidenceId)
        return setError(data.error ?? "No pudimos registrar la foto.");
      if (data.uploadUrl)
        await fetch(data.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        }).catch(() => null);
      setItems((prev) => [
        ...prev,
        { id: data.evidenceId!, originalFilename: file.name, notes: note.trim() || null },
      ]);
      setNote("");
    } catch {
      setError("Error de conexión al subir la foto.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Ventana de llegada ({windowHours}h)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Si todo está bien, no tenés que hacer nada.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${isExpired ? "bg-slate-100 text-slate-700" : "bg-emerald-50 text-emerald-700"}`}
        >
          {isExpired ? (
            "Cerrada"
          ) : (
            <>
              <span className="sr-only">Tiempo restante: </span>
              {formatCountdown(remainingMs)}
            </>
          )}
        </span>
      </div>

      {canUpload ? (
        <div className="space-y-2.5 rounded-xl bg-slate-50 p-3.5">
          <p className="text-xs text-slate-600">
            ¿Notaste algún detalle previo al llegar? Subí hasta 3 fotos ({items.length}/3).
          </p>
          <label htmlFor="arrival-note" className="sr-only">
            Nota breve sobre la foto (opcional)
          </label>
          <input
            id="arrival-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={160}
            placeholder="Nota breve (opcional, ej. rayón en mesa)"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
          <label className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-dashed border-emerald-400 bg-white px-4 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 focus-within:ring-2 focus-within:ring-emerald-700 focus-within:ring-offset-2">
            {uploading ? "Subiendo foto..." : "Subir foto de llegada"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>
        </div>
      ) : (
        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
          {isFull
            ? "Ya registraste el máximo de 3 fotos de llegada."
            : "La ventana de llegada finalizó."}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      )}
      {items.length > 0 && (
        <ul className="space-y-1.5">
          {items.map((item, idx) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
            >
              <span className="truncate font-medium text-slate-800">
                {item.originalFilename ?? `Foto ${idx + 1}`}
              </span>
              {item.notes && <span className="truncate text-slate-600">{item.notes}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
