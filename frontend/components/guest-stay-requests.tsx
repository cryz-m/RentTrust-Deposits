"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StayRequestStatusBadge } from "@/components/stay-requests-panel";
import { classifyStayRequestsError, STAY_REQUESTS_LOGIN_HREF, type StayRequestsLoadError } from "@/lib/stay-requests-load-error";
import type { StayRequestDto } from "@/server/stay-requests/service";

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("es-CR", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Costa_Rica" });

class HttpError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
}

export function GuestStayRequests() {
  const [requests, setRequests] = useState<StayRequestDto[] | null>(null);
  const [error, setError] = useState<StayRequestsLoadError | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/stay-requests")
      .then(async (res) => {
        if (!res.ok) throw new HttpError(res.status);
        return ((await res.json()) as { requests: StayRequestDto[] }).requests;
      })
      .then((list) => active && setRequests(list))
      .catch((e: unknown) => active && setError(classifyStayRequestsError(e instanceof HttpError ? e.status : null)));
    return () => { active = false; };
  }, []);

  if (error === "login") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <p className="font-semibold text-slate-900">Inicia sesión para ver tus solicitudes</p>
        <Link href={STAY_REQUESTS_LOGIN_HREF} className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700">
          Iniciar sesión
        </Link>
      </div>
    );
  }
  if (error) return <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">No pudimos cargar tus solicitudes. Recarga la página.</p>;
  if (!requests) return <p role="status" className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Cargando solicitudes...</p>;
  if (requests.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="font-semibold text-slate-900">Aún no enviaste solicitudes</p>
        <Link href="/propiedades" className="mt-3 inline-block text-sm font-semibold text-emerald-700 hover:text-emerald-800">Explorar alojamientos</Link>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {requests.map((r) => (
        <li key={r.id} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Link href={`/propiedades/${r.property.id}`} className="font-semibold text-slate-900 hover:text-emerald-700">{r.property.name}</Link>
              <p className="text-sm text-slate-500">{fmtDate(r.checkInAt)} – {fmtDate(r.checkoutAt)}</p>
            </div>
            <StayRequestStatusBadge status={r.status} />
          </div>
          {r.status === "PENDING" && <p className="text-sm text-slate-600">Esperando respuesta del anfitrión. Te avisaremos por correo.</p>}
          {r.status === "DECLINED" && <p className="text-sm text-slate-600">El anfitrión no pudo aceptar estas fechas.</p>}
          {r.depositSlug && (
            <Link href={`/d/${r.depositSlug}`} className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700">
              Abrir mi link de estadía
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
