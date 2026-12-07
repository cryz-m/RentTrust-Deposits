import { GuestStayRequests } from "@/components/guest-stay-requests";
import { PublicHeader } from "@/components/public-header";

export const dynamic = "force-dynamic";

export default function MyStayRequestsPage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <PublicHeader />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Mis solicitudes</h1>
          <p className="mt-1 text-sm text-slate-600">Cuando el anfitrión apruebe, aquí tienes el link que te acompaña en toda la estadía.</p>
        </div>
        <GuestStayRequests />
      </div>
    </main>
  );
}
