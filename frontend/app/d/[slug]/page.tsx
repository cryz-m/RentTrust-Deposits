import { GuestDepositPortal } from "@/components/guest-deposit-portal";

export default async function PublicDepositPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:py-10">
      <div className="mx-auto mb-5 flex max-w-lg items-center justify-between">
        <span className="text-sm font-bold tracking-tight text-slate-900">RentTrust</span>
        <span className="text-xs font-medium text-slate-500">Estadía protegida</span>
      </div>
      <GuestDepositPortal slug={slug} />
    </main>
  );
}
