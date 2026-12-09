"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { sanitizeNextPath } from "@/lib/auth-redirect";

export type LoginRole = "GUEST" | "HOST";

interface OtpLoginCardProps {
  role?: LoginRole;
  nextPath?: string;
  initialError?: string | null;
  /** Email already known for this user (e.g. entered by the host). */
  initialEmail?: string;
  /** When true and initialEmail is set, the code is sent on mount and the email step is skipped. */
  autoSendOtp?: boolean;
  onAuthenticated?: (user: { id: string; email: string; role: string }) => void;
}

export function OtpLoginCard({
  role = "GUEST",
  nextPath = "/dashboard",
  initialError = null,
  initialEmail = "",
  autoSendOtp = false,
  onAuthenticated,
}: OtpLoginCardProps) {
  const router = useRouter();
  const safeNextPath = sanitizeNextPath(nextPath);
  const shouldAutoSend = autoSendOtp && initialEmail.trim() !== "";
  const [step, setStep] = useState<"email" | "otp">(shouldAutoSend ? "otp" : "email");
  const [email, setEmail] = useState(initialEmail);
  const autoSentRef = useRef(false);
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === "otp") codeInputRef.current?.focus();
  }, [step]);

  async function postJson<T>(url: string, body: object): Promise<{ ok: boolean; data: T }> {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { ok: res.ok, data: (await res.json()) as T };
  }

  async function runSubmit(e: FormEvent, fn: () => Promise<void>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await fn();
    } catch {
      setError("Error de conexión. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  async function requestOtp(targetEmail: string): Promise<boolean> {
    const { ok, data } = await postJson<{ devCode?: string }>("/api/auth/otp/request", {
      email: targetEmail,
      role,
    });
    if (!ok) {
      setError("No pudimos enviar el código. Verifica tu correo.");
      return false;
    }
    setDevCode(data.devCode ?? null);
    return true;
  }

  const handleRequestOtp = (e: FormEvent) =>
    runSubmit(e, async () => {
      if (await requestOtp(email)) setStep("otp");
    });

  const handleResendOtp = async () => {
    setLoading(true);
    setError(null);
    setCode("");
    try {
      await requestOtp(email);
    } catch {
      setError("Error de conexión. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!shouldAutoSend || autoSentRef.current) return;
    autoSentRef.current = true;
    setLoading(true);
    requestOtp(initialEmail.trim())
      .then((sent) => {
        if (!sent) setStep("email");
      })
      .catch(() => {
        setError("Error de conexión. Intenta de nuevo.");
        setStep("email");
      })
      .finally(() => setLoading(false));
    // Runs once on mount: the email is fixed for an auto-sent challenge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleVerifyOtp = (e: FormEvent) =>
    runSubmit(e, async () => {
      const { ok, data } = await postJson<{ user?: { id: string; email: string; role: string } }>(
        "/api/auth/otp/verify",
        { email, code },
      );
      if (!ok || !data.user)
        return setError("Código incorrecto o vencido. Revisa e intenta nuevamente.");
      if (onAuthenticated) onAuthenticated(data.user);
      else {
        router.push(safeNextPath);
        router.refresh();
      }
    });

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      {error && (
        <p
          id="login-error"
          role="alert"
          className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      {step === "email" ? (
        <form onSubmit={handleRequestOtp} className="space-y-4">
          <label className="block text-sm font-medium text-slate-700">
            Correo electrónico
            <input
              type="email"
              required
              autoComplete="email"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "login-error" : undefined}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-base text-slate-900 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
          >
            {loading ? "Enviando código..." : "Continuar con código"}
          </button>
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="mx-3 text-xs font-medium text-slate-600">o</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>
          <a
            href={`/api/auth/google?role=${role}&next=${encodeURIComponent(safeNextPath)}`}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Continuar con Google
          </a>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <p id="otp-instructions" className="text-sm text-slate-600">
            Ingresa el código de 6 dígitos enviado a{" "}
            <span className="font-medium text-slate-900">{email}</span>.
          </p>
          {devCode && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs text-slate-600">
              Código local: {devCode}
            </p>
          )}
          <label htmlFor="otp-code" className="sr-only">
            Código de verificación de 6 dígitos
          </label>
          <input
            ref={codeInputRef}
            id="otp-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "login-error otp-instructions" : "otp-instructions"}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="000000"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-center font-mono text-lg tracking-[0.35em] text-slate-900 tabular-nums outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
          <button
            type="submit"
            disabled={loading || code.length !== 6}
            className="min-h-[44px] w-full rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
          >
            {loading
              ? code.length === 6
                ? "Verificando..."
                : "Enviando código..."
              : "Verificar e ingresar"}
          </button>
          {shouldAutoSend ? (
            <button
              type="button"
              disabled={loading}
              onClick={handleResendOtp}
              className="min-h-[44px] w-full rounded-xl text-sm font-medium text-slate-600 hover:text-slate-900 disabled:opacity-60"
            >
              Reenviar código
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
              }}
              className="min-h-[44px] w-full rounded-xl text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Cambiar correo
            </button>
          )}
        </form>
      )}
    </div>
  );
}
