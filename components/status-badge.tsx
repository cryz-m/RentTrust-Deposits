interface StatusBadgeProps {
  label: string;
  value: string;
  tone?: "success" | "neutral";
}

export function StatusBadge({ label, value, tone = "neutral" }: StatusBadgeProps) {
  const dotClass = tone === "success" ? "bg-emerald-500" : "bg-sky-500";

  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
      <div className="flex items-center gap-2.5">
        <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} aria-hidden="true" />
        <span className="text-sm font-medium text-slate-700">{label}</span>
      </div>
      <span className="font-mono text-xs font-semibold text-slate-900">{value}</span>
    </div>
  );
}
