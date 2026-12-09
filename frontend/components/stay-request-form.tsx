"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { OtpLoginCard } from "@/components/otp-login-card";

const INPUT = "mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20";

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function StayRequestForm({ propertyId, propertyName }: { propertyId: string; propertyName: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"form" | "verify" | "sent">("form");
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [form, setForm] = useState({ checkInAt: "", checkoutAt: "", guestName: "", email: "", guestPhone: "", message: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!active || !res.ok) return;
        const data = (await res.json()) as { user?: { email?: string } };
        if (data.user?.email) setAuthEmail(data.user.email);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const field = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function sendRequest() {
    setSubmitting(true); setError(null);
    try {
      const res = await fetch("/api/stay-requests", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, checkInAt: form.checkInAt, checkoutAt: form.checkoutAt, guestName: form.guestName, guestPhone: form.guestPhone, message: form.message }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error === "You cannot request a stay at your own property." ? "No puedes solicitar una estadía en tu propio alojamiento." : "No pudimos enviar la solicitud. Revisa las fechas e intenta de nuevo.");
        setStep("form");
        return;
      }
      setStep("sent");
      router.refresh(); // re-render the server header with the new session
    } catch {
      setError("Error de conexión. Intenta nuevamente.");
      setStep("form");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (form.checkoutAt <= form.checkInAt) return setError("La salida debe ser posterior a la llegada.");
    if (authEmail) return void sendRequest();
    setError(null);
    setStep("verify");
  }

  if (step === "sent") {
    return (
      <div role="status" className="space-y-3 rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
        <p className="text-lg font-bold text-slate-900">¡Solicitud enviada!</p>
        <p className="text-sm text-slate-600">
          Le avisamos al anfitrión de <span className="font-semibold">{propertyName}</span>. Cuando la apruebe te llegará por correo el link para proteger tu depósito.
        </p>
        <Link href="/mis-solicitudes" className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700">
          Ver mis solicitudes
        </Link>
      </div>
    );
  }

  if (step === "verify") {
    return (
      <div className="space-y-3">
        <p className="text-center text-sm font-medium text-slate-700">Último paso: confirma tu correo para enviar la solicitud</p>
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
        <OtpLoginCard role="GUEST" initialEmail={form.email} autoSendOtp onAuthenticated={(user) => { setAuthEmail(user.email); void sendRequest(); }} />
        <button type="button" onClick={() => setStep("form")} className="min-h-[44px] w-full text-sm font-medium text-slate-600 hover:text-slate-900">Volver a la solicitud</button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-base font-bold text-slate-900">Solicitar estadía</h2>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{error}</p>}
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-medium text-slate-700">Llegada
          <input type="date" required min={todayIso()} value={form.checkInAt} onChange={(e) => field("checkInAt")(e.target.value)} className={INPUT} />
        </label>
        <label className="block text-sm font-medium text-slate-700">Salida
          <input type="date" required min={form.checkInAt || todayIso()} value={form.checkoutAt} onChange={(e) => field("checkoutAt")(e.target.value)} className={INPUT} />
        </label>
      </div>
      <label className="block text-sm font-medium text-slate-700">Nombre completo
        <input type="text" required autoComplete="name" value={form.guestName} onChange={(e) => field("guestName")(e.target.value)} placeholder="Sofía Ramírez" className={INPUT} />
      </label>
      {authEmail ? (
        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">Solicitando como <span className="font-semibold text-slate-900">{authEmail}</span></p>
      ) : (
        <label className="block text-sm font-medium text-slate-700">Correo electrónico
          <input type="email" required autoComplete="email" value={form.email} onChange={(e) => field("email")(e.target.value)} placeholder="sofia@correo.com" className={INPUT} />
        </label>
      )}
      <label className="block text-sm font-medium text-slate-700">WhatsApp (opcional)
        <input type="tel" autoComplete="tel" value={form.guestPhone} onChange={(e) => field("guestPhone")(e.target.value)} placeholder="+506 8888 8888" className={INPUT} />
      </label>
      <label className="block text-sm font-medium text-slate-700">Mensaje al anfitrión (opcional)
        <textarea rows={3} value={form.message} onChange={(e) => field("message")(e.target.value)} placeholder="Hora estimada de llegada, cantidad de personas..." className={`${INPUT} py-2.5`} />
      </label>
      <button type="submit" disabled={submitting} className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60">
        {submitting ? "Enviando..." : "Solicitar estadía"}
      </button>
      <p className="text-center text-xs text-slate-500">No se cobra nada ahora. Pagas el depósito solo si el anfitrión aprueba.</p>
    </form>
  );
}
