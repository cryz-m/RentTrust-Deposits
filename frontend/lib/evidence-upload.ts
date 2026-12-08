/**
 * Browser-side evidence upload: register → signed PUT (size + checksum bound) → server confirm.
 * Every step must succeed; a failed PUT or a rejected confirm never yields an evidence id.
 */
export async function sha256Hex(file: Blob): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export type EvidenceUploadFields = {
  depositRequestId: string;
  stage: "ARRIVAL_2H" | "CHECKOUT_CLAIM" | "DISPUTE_RESPONSE";
  claimDisputeId?: string;
  notes?: string;
};

export type EvidenceUploadResult = { ok: true; evidenceId: string } | { ok: false; error: string };

export async function uploadEvidenceFile(file: File, fields: EvidenceUploadFields, fetchFn: typeof fetch = fetch): Promise<EvidenceUploadResult> {
  const sha256Hash = await sha256Hex(file);
  const res = await fetchFn("/api/evidence/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...fields, mimeType: file.type, sizeBytes: file.size, sha256Hash, originalFilename: file.name }),
  });
  const data = (await res.json().catch(() => ({}))) as { evidenceId?: string; uploadUrl?: string; uploadHeaders?: Record<string, string>; error?: string };
  if (!res.ok || !data.evidenceId || !data.uploadUrl) return { ok: false, error: data.error ?? "No pudimos registrar el archivo." };

  const put = await fetchFn(data.uploadUrl, { method: "PUT", headers: { "content-type": file.type, ...data.uploadHeaders }, body: file }).catch(() => null);
  if (!put?.ok) return { ok: false, error: "No pudimos subir el archivo. Probá de nuevo." };

  const confirm = await fetchFn(`/api/evidence/${encodeURIComponent(data.evidenceId)}/confirm`, { method: "POST" });
  if (!confirm.ok) {
    const err = (await confirm.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: err.error ?? "No pudimos verificar el archivo subido." };
  }
  return { ok: true, evidenceId: data.evidenceId };
}
