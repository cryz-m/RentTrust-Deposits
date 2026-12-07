import Link from "next/link";
import { cookies } from "next/headers";
import { BrandMark } from "@/components/brand-mark";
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
  const account = role
    ? {
        href: role === "GUEST" ? "/mis-solicitudes" : "/dashboard",
        label: role === "GUEST" ? "Mis solicitudes" : "Mi panel",
      }
    : { href: "/login", label: "Iniciar sesión" };

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
      <BrandMark />
      <nav aria-label="Principal" className="flex flex-wrap items-center gap-1 text-sm sm:gap-2">
        <Link
          href="/propiedades"
          className="rounded-lg px-2.5 py-2 font-medium whitespace-nowrap text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          Alojamientos
        </Link>
        <Link
          href={account.href}
          prefetch={false}
          className="rounded-lg bg-slate-900 px-3.5 py-2 font-semibold whitespace-nowrap text-white transition hover:bg-slate-800"
        >
          {account.label}
        </Link>
      </nav>
    </header>
  );
}
