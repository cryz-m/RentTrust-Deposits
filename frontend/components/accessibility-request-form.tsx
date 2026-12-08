"use client";

import { useState, type FormEvent } from "react";
import {
  ACCESSIBILITY_REQUEST_LIMITS,
  ACCESSIBILITY_RESPONSE_BUSINESS_DAYS,
} from "@/lib/accessibility";

const INPUT_CLASS =
  "mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-emerald-700";

export function AccessibilityRequestForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/public/accessibility-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message }),
      });
      if (!res.ok) {
        setError("No pudimos enviar la solicitud. Revisa los datos e intenta de nuevo.");
        return;
      }
      setSent(true);
      setMessage("");
    } catch {
      setError("Error de conexión. Intenta nuevamente.");
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
        Recibimos tu solicitud. Te responderemos en un máximo de{" "}
        {ACCESSIBILITY_RESPONSE_BUSINESS_DAYS} días hábiles.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      <label className="block text-sm font-medium text-slate-700">
        Nombre
        <input
          type="text"
          required
          autoComplete="name"
          maxLength={ACCESSIBILITY_REQUEST_LIMITS.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Correo de contacto
        <input
          type="email"
          required
          autoComplete="email"
          maxLength={ACCESSIBILITY_REQUEST_LIMITS.email}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Describe la barrera o el ajuste que necesitas
        <textarea
          required
          maxLength={ACCESSIBILITY_REQUEST_LIMITS.message}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className={`${INPUT_CLASS} min-h-[120px] py-2.5`}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={submitting}
        className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
      >
        {submitting ? "Enviando..." : "Enviar solicitud"}
      </button>
    </form>
  );
}
