import Link from "next/link";
import { OtpLoginCard, type LoginRole } from "@/components/otp-login-card";

const ERROR_MESSAGES: Record<string, string> = {
  google_not_configured: "El inicio de sesión con Google aún no está configurado en este entorno.",
  google_state_invalid: "La sesión de Google expiró. Intenta nuevamente.",
  google_oauth_failed: "No pudimos completar el ingreso con Google. Intenta de nuevo o usa tu correo.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; role?: string }> }) {
  const params = await searchParams;
  const role: LoginRole = params.role === "HOST" ? "HOST" : "GUEST";
  const nextPath = params.next && params.next.startsWith("/") && !params.next.startsWith("//") ? params.next : "/dashboard";
  const switchRoleHref = `/login?${new URLSearchParams({ role: role === "HOST" ? "GUEST" : "HOST", next: nextPath }).toString()}`;
  const initialError = params.error ? (ERROR_MESSAGES[params.error] ?? "Ocurrió un error al iniciar sesión.") : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider text-emerald-700 uppercase">RentTrust</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Inicia sesión</h1>
          <p className="mt-1 text-sm text-slate-600">Gestiona tu depósito de garantía de forma segura.</p>
        </div>
        <Link href="/" className="text-sm font-medium text-slate-600 hover:text-slate-900">Volver</Link>
      </div>
      <OtpLoginCard key={role} role={role} nextPath={nextPath} initialError={initialError} />
      <p className="mt-4 text-center text-sm text-slate-600">
        {role === "HOST" ? "¿Vas a hospedarte?" : "¿Administrás un alojamiento?"}{" "}
        <Link href={switchRoleHref} className="font-semibold text-emerald-700 hover:text-emerald-800">
          {role === "HOST" ? "Ingresá como huésped" : "Ingresá como anfitrión"}
        </Link>
      </p>
    </main>
  );
}
