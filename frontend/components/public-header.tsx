import Link from "next/link";
import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/server/auth/session";

async function getSessionRole(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    return verifySessionToken(token)?.role ?? null;
  } catch {
    return null;
  }
}

export async function PublicHeader() {
  const role = await getSessionRole();
  return (
    <header className="flex items-center justify-between gap-3">
      <Link href="/" className="text-base font-bold tracking-tight text-slate-900">RentTrust</Link>
      <nav className="flex items-center gap-3 text-sm">
        <Link href="/propiedades" className="font-medium text-slate-600 transition hover:text-slate-900">Alojamientos</Link>
        {role ? (
          <Link
            href={role === "GUEST" ? "/mis-solicitudes" : "/dashboard"}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-900 shadow-xs transition hover:bg-slate-100"
          >
            {role === "GUEST" ? "Mis solicitudes" : "Mi panel"}
          </Link>
        ) : (
          <Link href="/login" className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-900 shadow-xs transition hover:bg-slate-100">
            Iniciar sesión
          </Link>
        )}
      </nav>
    </header>
  );
}
