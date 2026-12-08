"use client";

import { useState } from "react";

interface LegalDocumentActionsProps {
  filename: string;
  content: string;
  hash: string;
  downloadLabel?: string;
}

export function LegalDocumentActions({
  filename,
  content,
  hash,
  downloadLabel = "Descargar copia (.txt)",
}: LegalDocumentActionsProps) {
  const [copied, setCopied] = useState(false);

  function handleDownload() {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopyHash() {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <button
        type="button"
        onClick={handleDownload}
        className="inline-flex min-h-[36px] items-center rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
      >
        {downloadLabel}
      </button>
      <button
        type="button"
        onClick={handleCopyHash}
        className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
      >
        {copied ? "SHA-256 copiado" : "Copiar SHA-256"}
      </button>
    </div>
  );
}
