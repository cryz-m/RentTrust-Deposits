"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { SiteFooter } from "@/components/site-footer";
import { BrandMark } from "@/components/brand-mark";

interface DashboardShellProps {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  role?: string | null;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Estadías" },
  { href: "/dashboard/properties", label: "Propiedades" },
  { href: "/dashboard/onboarding", label: "Requisitos" },
  { href: "/dashboard/deposits/new", label: "Nuevo depósito" },
] as const;

export function DashboardShell({ children, title, subtitle, role }: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [fetchedRole, setFetchedRole] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (role !== undefined) return;
    let active = true;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { role?: string } } | null) => {
        if (active && data?.user?.role) setFetchedRole(data.user.role);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [role]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  const effectiveRole = role !== undefined ? role : fetchedRole;
  const isActive = (href: string) =>
    href === "/dashboard" ? pathname === href : pathname.startsWith(href);
  const links =
    effectiveRole === "ADMIN_MEDIATOR"
      ? [
          ...NAV_ITEMS,
          { href: "/admin/disputes", label: "Mediación" },
          { href: "/admin/payments", label: "Pagos" },
          { href: "/admin/reconciliation", label: "Conciliación" },
        ]
      : NAV_ITEMS;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur lg:sticky">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="contents lg:flex lg:items-center lg:gap-6">
            <BrandMark href="/dashboard" />
            <nav
              aria-label="Navegación principal"
              className="order-last flex w-full flex-wrap items-center gap-1 sm:gap-2 lg:order-none lg:w-auto"
            >
              {links.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive(item.href) ? "page" : undefined}
                  className={`min-h-[40px] shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive(item.href) ? "bg-emerald-50 text-emerald-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            {loggingOut ? "Saliendo..." : "Cerrar sesión"}
          </button>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10"
      >
        {(title || subtitle) && (
          <div className="mb-8 border-b border-slate-200 pb-5">
            {title && <h1 className="text-3xl font-bold text-slate-900">{title}</h1>}
            {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-slate-600">{subtitle}</p>}
          </div>
        )}
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
