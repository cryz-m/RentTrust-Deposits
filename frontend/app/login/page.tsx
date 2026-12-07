import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { OtpLoginCard, type LoginRole } from "@/components/otp-login-card";
import { SiteFooter } from "@/components/site-footer";

const ERROR_MESSAGES: Record<string, string> = {
  google_not_configured: "El inicio de sesión con Google aún no está configurado en este entorno.",
  google_state_invalid: "La sesión de Google expiró. Intenta nuevamente.",
  google_oauth_failed:
    "No pudimos completar el ingreso con Google. Intenta de nuevo o usa tu correo.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; role?: string }>;
}) {
  const params = await searchParams;
  const role: LoginRole = params.role === "HOST" ? "HOST" : "GUEST";
  const nextPath =
    params.next && params.next.startsWith("/") && !params.next.startsWith("//")
      ? params.next
      : "/dashboard";
  const switchRoleHref = `/login?${new URLSearchParams({
    role: role === "HOST" ? "GUEST" : "HOST",
    next: nextPath,
  }).toString()}`;
  const initialError = params.error
    ? (ERROR_MESSAGES[params.error] ?? "Ocurrió un error al iniciar sesión.")
    : null;

  return (
    <div className="flex min-h-screen flex-col">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12"
      >
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <BrandMark />
          <Link
            href="/"
            className="shrink-0 text-sm font-medium text-slate-700 underline underline-offset-2 hover:text-slate-900"
          >
            Volver al inicio
          </Link>
        </div>
        <div className="mb-6">
          <h1 className="text-3xl font-extrabold text-slate-900">
            {role === "HOST" ? "Panel de anfitrión" : "Inicia sesión"}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {role === "HOST"
              ? "Publica alojamientos y gestiona depósitos en escrow."
              : "Sigue tus solicitudes y tu depósito de garantía."}
          </p>
        </div>
        <OtpLoginCard key={role} role={role} nextPath={nextPath} initialError={initialError} />
        <p className="mt-4 text-center text-sm text-slate-600">
          {role === "HOST" ? "¿Vas a hospedarte?" : "¿Administrás un alojamiento?"}{" "}
          <Link
            href={switchRoleHref}
            prefetch={false}
            className="font-semibold text-emerald-800 underline underline-offset-2 hover:text-emerald-900"
          >
            {role === "HOST" ? "Ingresá como huésped" : "Ingresá como anfitrión"}
          </Link>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
