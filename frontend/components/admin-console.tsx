import type { ReactNode } from "react";

export function formatDateTime(value: string | null): string {
  return value ? value.replace("T", " ").replace(/\.\d+Z$/, "Z") : "-";
}

export function ConsoleFilterForm({
  action,
  states,
  hidden = {},
  withDepositUser = true,
  exportHref,
  values,
}: {
  action: string;
  states: readonly string[];
  hidden?: Record<string, string>;
  withDepositUser?: boolean;
  exportHref?: string;
  values: Record<string, string | undefined>;
}) {
  const input = "rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm";
  return (
    <form
      method="get"
      action={action}
      className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className="text-xs font-medium text-slate-600">
        Estado
        <select name="state" defaultValue={values.state ?? ""} className={`${input} mt-1 block`}>
          <option value="">Todos</option>
          {states.map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">
        Provider
        <input name="provider" defaultValue={values.provider} className={`${input} mt-1 block`} />
      </label>
      <label className="text-xs font-medium text-slate-600">
        Desde
        <input
          type="date"
          name="from"
          defaultValue={values.from}
          className={`${input} mt-1 block`}
        />
      </label>
      <label className="text-xs font-medium text-slate-600">
        Hasta
        <input type="date" name="to" defaultValue={values.to} className={`${input} mt-1 block`} />
      </label>
      {withDepositUser ? (
        <>
          <label className="text-xs font-medium text-slate-600">
            Depósito
            <input name="deposit" defaultValue={values.deposit} className={`${input} mt-1 block`} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Usuario
            <input name="user" defaultValue={values.user} className={`${input} mt-1 block`} />
          </label>
        </>
      ) : null}
      <button
        type="submit"
        className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
      >
        Filtrar
      </button>
      {exportHref ? (
        <a
          href={exportHref}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
        >
          Exportar CSV
        </a>
      ) : null}
    </form>
  );
}

export function ConsoleTable({
  headers,
  empty,
  children,
}: {
  headers: string[];
  empty: boolean;
  children: ReactNode;
}) {
  if (empty) {
    return (
      <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Sin resultados para los filtros actuales.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            {headers.map((header) => (
              <th key={header} className="px-3 py-2 font-semibold">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

export function Cell({ children, mono = false }: { children: ReactNode; mono?: boolean }) {
  return <td className={`px-3 py-2 align-top ${mono ? "font-mono text-xs" : ""}`}>{children}</td>;
}

export function JsonBlock({ value }: { value: unknown }) {
  return (
    <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}
