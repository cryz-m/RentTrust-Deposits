import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { GuestDepositPortal } from "@/components/guest-deposit-portal";
import { SiteFooter } from "@/components/site-footer";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { prisma } from "@/server/db";
import { getPortalInitialUser } from "@/server/deposits/portal-session";
import { isPublicDepositLinkActive } from "@/server/deposits/public-link";

export const dynamic = "force-dynamic";

export default async function PublicDepositPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!(await isPublicDepositLinkActive(slug, prisma))) notFound();
  const initialUser = getPortalInitialUser((await cookies()).get(SESSION_COOKIE_NAME)?.value);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 sm:py-10">
        <div className="mx-auto mb-5 flex max-w-lg items-center justify-between">
          <Link
            href="/"
            className="text-sm font-bold tracking-tight text-slate-900 underline-offset-2 hover:underline"
          >
            RentTrust
          </Link>
          <span className="text-xs font-medium text-slate-600">Estadía protegida</span>
        </div>
        <GuestDepositPortal slug={slug} initialUser={initialUser} />
      </main>
      <SiteFooter />
    </div>
  );
}
