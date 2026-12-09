import assert from "node:assert/strict";
import test from "node:test";
import { uploadEvidenceFile } from "../lib/evidence-upload.ts";

function fakeFetch(opts: { putStatus: number; confirmStatus?: number }) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === "/api/evidence/upload-url") return Response.json({ evidenceId: "ev_1", uploadUrl: "https://r2.example/obj", uploadHeaders: { "x-amz-checksum-sha256": "abc=" } }, { status: 201 });
    if (url === "https://r2.example/obj") return new Response(null, { status: opts.putStatus });
    return Response.json(opts.confirmStatus === 200 ? { evidenceId: "ev_1" } : { error: "Stored evidence does not match the declared file." }, { status: opts.confirmStatus ?? 200 });
  }) as typeof fetch;
  return { fn, calls };
}

const file = new File([Buffer.from("photo")], "photo.jpg", { type: "image/jpeg" });

test("uploadEvidenceFile sends the signed checksum header and confirms the upload", async () => {
  const { fn, calls } = fakeFetch({ putStatus: 200, confirmStatus: 200 });
  assert.deepEqual(await uploadEvidenceFile(file, { depositRequestId: "dep_1", stage: "CHECKOUT_CLAIM" }, fn), { ok: true, evidenceId: "ev_1" });
  assert.equal((calls[1].init?.headers as Record<string, string>)["x-amz-checksum-sha256"], "abc=");
  // The signed content-type must reach storage as a single value, not "a, a".
  assert.equal(new Headers(calls[1].init?.headers).get("content-type"), "image/jpeg");
  assert.equal(calls[2].url, "/api/evidence/ev_1/confirm");
});

test("uploadEvidenceFile never returns an evidence id when the PUT or confirm fails", async () => {
  const failedPut = await uploadEvidenceFile(file, { depositRequestId: "dep_1", stage: "CHECKOUT_CLAIM" }, fakeFetch({ putStatus: 403 }).fn);
  assert.equal(failedPut.ok, false);
  const rejected = await uploadEvidenceFile(file, { depositRequestId: "dep_1", stage: "CHECKOUT_CLAIM" }, fakeFetch({ putStatus: 200, confirmStatus: 422 }).fn);
  assert.deepEqual(rejected, { ok: false, error: "Stored evidence does not match the declared file." });
});
