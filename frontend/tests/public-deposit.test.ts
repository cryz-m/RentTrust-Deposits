import assert from "node:assert/strict";
import test from "node:test";
import { formatAutoReturnWindow, formatPublicAmount, validateGuestInfoPayload } from "../lib/deposit-ui.ts";
import { parsePropertyDescription } from "../server/properties/service.ts";

test("parsePropertyDescription and public summary formatting work for guest checkout", () => {
  const meta = parsePropertyDescription(JSON.stringify({ summary: "Beach house", photoUrl: "https://ex.com/p.jpg", coveredConcepts: ["Llaves", "Limpieza"] }));
  assert.deepEqual(meta, { summary: "Beach house", photoUrl: "https://ex.com/p.jpg", coveredConcepts: ["Llaves", "Limpieza"] });
  assert.equal(formatPublicAmount(250, "USDC"), "$250.00 USD");
  assert.match(formatPublicAmount(50000, "CRC"), /50/);
  assert.equal(formatAutoReturnWindow(48), "Devolución automática en 48h post check-out");
});

test("validateGuestInfoPayload enforces required fields and Ley 7472 acceptance", () => {
  assert.equal(validateGuestInfoPayload({ guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "88888888", acceptedTerms: false }).ok, false);
  assert.equal(validateGuestInfoPayload({ guestName: "", guestEmail: "ana@ex.com", guestPhone: "88888888", acceptedTerms: true }).ok, false);
  const valid = validateGuestInfoPayload({ guestName: " Ana ", guestEmail: "ANA@EX.COM", guestPhone: "+506 8888 8888", documentId: "1-1234", acceptedTerms: true });
  assert.deepEqual(valid, {
    ok: true,
    data: { guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentId: "1-1234" },
  });
  assert.deepEqual(
    validateGuestInfoPayload({ guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentId: "AB12345", documentType: "passport", acceptedTerms: true }),
    { ok: true, data: { guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentId: "AB12345", documentType: "PASSPORT" } },
  );
  assert.equal(
    validateGuestInfoPayload({ guestName: "Ana", guestEmail: "ana@ex.com", guestPhone: "+506 8888 8888", documentType: "drivers-license", acceptedTerms: true }).ok,
    false,
  );
});
