import { GuestStayRequests } from "@/components/guest-stay-requests";
import { PublicFooter } from "@/components/public-footer";
import { PublicHeader } from "@/components/public-header";

export const dynamic = "force-dynamic";

export default function MyStayRequestsPage() {
  return (
    <main className="min-h-screen px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-2xl space-y-8">
        <PublicHeader />
        <div>
          <h1 className="text-3xl font-extrabold text-slate-900">Mis solicitudes</h1>
          <p className="mt-1 text-sm text-slate-600">Cuando el anfitrión apruebe, aquí tienes el link que te acompaña en toda la estadía.</p>
        </div>
        <GuestStayRequests />
        <PublicFooter />
      </div>
    </main>
  );
}
