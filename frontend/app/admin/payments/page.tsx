import Link from "next/link";
import { DashboardShell } from "@/components/dashboard-shell";
import {
  Cell,
  ConsoleFilterForm,
  ConsoleTable,
  JsonBlock,
  formatDateTime,
} from "@/components/admin-console";
import {
  PAYMENT_INTENT_STATES,
  PAYOUT_STATES,
  WEBHOOK_STATES,
  listPaymentIntents,
  listPayouts,
  listWebhookEvents,
  parseConsoleFilters,
} from "@/server/admin/payments-console";
import { requireAdminPage } from "../require-admin";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "intents", label: "Intents", states: PAYMENT_INTENT_STATES },
  { id: "payouts", label: "Payouts", states: PAYOUT_STATES },
  { id: "webhooks", label: "Webhooks", states: WEBHOOK_STATES },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default async function AdminPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage("/admin/payments");
  const query = await searchParams;
  const tab: TabId = TABS.find((t) => t.id === query.tab)?.id ?? "intents";
  const filters = parseConsoleFilters(query);
  const values = {
    state: filters.state,
    provider: filters.provider,
    from: typeof query.from === "string" ? query.from : undefined,
    to: typeof query.to === "string" ? query.to : undefined,
    deposit: filters.depositId,
    user: filters.userId,
  };
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <DashboardShell
      role="ADMIN_MEDIATOR"
      title="Consola de pagos"
      subtitle="Vista de solo lectura de intents, payouts y webhooks. Los payloads se muestran redactados."
    >
      <div className="space-y-4">
        <nav className="flex gap-2" aria-label="Secciones">
          {TABS.map((t) => (
            <Link
              key={t.id}
              href={`/admin/payments?tab=${t.id}`}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                t.id === tab ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <ConsoleFilterForm
          action="/admin/payments"
          states={current.states}
          hidden={{ tab }}
          withDepositUser={tab !== "webhooks"}
          values={values}
        />
        {tab === "intents" ? <IntentsTable filters={filters} /> : null}
        {tab === "payouts" ? <PayoutsTable filters={filters} /> : null}
        {tab === "webhooks" ? <WebhooksTable filters={filters} /> : null}
      </div>
    </DashboardShell>
  );
}

async function IntentsTable({ filters }: { filters: ReturnType<typeof parseConsoleFilters> }) {
  const rows = await listPaymentIntents(filters);
  return (
    <ConsoleTable
      headers={[
        "Intent",
        "Estado",
        "Provider",
        "Fiat",
        "USDC",
        "Depósito",
        "Usuario",
        "Creado",
        "Error",
      ]}
      empty={rows.length === 0}
    >
      {rows.map((row) => (
        <tr key={row.id}>
          <Cell mono>
            <Link className="text-sky-700 underline" href={`/admin/payments/${row.id}`}>
              {row.id}
            </Link>
          </Cell>
          <Cell>{row.status}</Cell>
          <Cell>{row.provider}</Cell>
          <Cell>
            {row.fiatAmount} {row.fiatCurrency}
          </Cell>
          <Cell>{row.usdcAmount}</Cell>
          <Cell mono>{row.depositRequestId}</Cell>
          <Cell mono>{row.userId}</Cell>
          <Cell>{formatDateTime(row.createdAt)}</Cell>
          <Cell>{row.failureReason ?? "-"}</Cell>
        </tr>
      ))}
    </ConsoleTable>
  );
}

async function PayoutsTable({ filters }: { filters: ReturnType<typeof parseConsoleFilters> }) {
  const rows = await listPayouts(filters);
  return (
    <ConsoleTable
      headers={[
        "Payout",
        "Estado",
        "Provider",
        "Monto",
        "Reintentos",
        "Depósito",
        "Usuario",
        "Creado",
        "Error",
      ]}
      empty={rows.length === 0}
    >
      {rows.map((row) => (
        <tr key={row.id}>
          <Cell mono>{row.id}</Cell>
          <Cell>{row.status}</Cell>
          <Cell>{row.provider}</Cell>
          <Cell>
            {row.amount} {row.currency}
          </Cell>
          <Cell>{row.retries}</Cell>
          <Cell mono>{row.depositRequestId}</Cell>
          <Cell mono>{row.userId}</Cell>
          <Cell>{formatDateTime(row.createdAt)}</Cell>
          <Cell>{row.failureReason ?? "-"}</Cell>
        </tr>
      ))}
    </ConsoleTable>
  );
}

async function WebhooksTable({ filters }: { filters: ReturnType<typeof parseConsoleFilters> }) {
  const rows = await listWebhookEvents(filters);
  return (
    <ConsoleTable
      headers={[
        "Evento",
        "Tipo",
        "Estado",
        "Provider",
        "Firma",
        "Recibido",
        "Error",
        "Payload (redactado)",
      ]}
      empty={rows.length === 0}
    >
      {rows.map((row) => (
        <tr key={row.id}>
          <Cell mono>{row.eventId}</Cell>
          <Cell>{row.eventType}</Cell>
          <Cell>{row.status}</Cell>
          <Cell>{row.provider}</Cell>
          <Cell>{row.signatureVerified ? "OK" : "INVÁLIDA"}</Cell>
          <Cell>{formatDateTime(row.createdAt)}</Cell>
          <Cell>{row.errorMessage ?? "-"}</Cell>
          <Cell>
            <details>
              <summary className="cursor-pointer text-sky-700">Ver</summary>
              <JsonBlock value={row.payload} />
            </details>
          </Cell>
        </tr>
      ))}
    </ConsoleTable>
  );
}
