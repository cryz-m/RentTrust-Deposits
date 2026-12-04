import assert from "node:assert/strict";
import test from "node:test";
import { getArrivalWindowState, recordArrivalCheckIn, validateArrivalEvidenceUpload, type ArrivalDb } from "../server/deposits/arrival.ts";
import { EscrowServiceError } from "../server/deposits/escrow.ts";

test("getArrivalWindowState computes open window and remaining photo slots", () => {
  const state = getArrivalWindowState({ checkInAt: new Date("2026-12-04T14:00:00Z"), windowHours: 2, existingCount: 1 }, new Date("2026-12-04T15:15:00Z"));
  assert.equal(state.isOpen, true);
  assert.equal(state.remainingMs, 45 * 60_000);
  assert.equal(state.maxPhotos, 3);
  assert.equal(state.remainingSlots, 2);
  assert.doesNotThrow(() => validateArrivalEvidenceUpload(state));
});

test("validateArrivalEvidenceUpload rejects expired window with 409", () => {
  const state = getArrivalWindowState({ checkInAt: new Date("2026-12-04T14:00:00Z"), arrivalEvidenceEndsAt: new Date("2026-12-04T16:00:00Z"), existingCount: 0 }, new Date("2026-12-04T16:00:01Z"));
  assert.equal(state.isOpen, false);
  assert.equal(state.remainingMs, 0);
  assert.throws(() => validateArrivalEvidenceUpload(state), (err) => err instanceof EscrowServiceError && err.status === 409);
});

test("validateArrivalEvidenceUpload rejects when 3 photos already exist", () => {
  const state = getArrivalWindowState({ checkInAt: new Date("2026-12-04T14:00:00Z"), existingCount: 3 }, new Date("2026-12-04T14:30:00Z"));
  assert.equal(state.isOpen, true);
  assert.equal(state.remainingSlots, 0);
  assert.throws(() => validateArrivalEvidenceUpload(state), (err) => err instanceof EscrowServiceError && err.status === 409);
});

test("recordArrivalCheckIn transitions FUNDED to CHECKED_IN and sets arrivalEvidenceEndsAt", async () => {
  const now = new Date("2026-12-04T14:10:00Z");
  const audits: Array<Record<string, unknown>> = [];
  const db: ArrivalDb = {
    depositRequest: {
      findUnique: async () => ({ id: "dep_1", hostId: "h1", guestId: "g1", status: "FUNDED", checkInAt: now, checkedInAt: null, arrivalEvidenceEndsAt: null, property: { arrivalEvidenceWindowHours: 2 } }),
      update: async ({ data }) => ({ id: "dep_1", hostId: "h1", guestId: "g1", status: "CHECKED_IN", checkInAt: now, checkedInAt: data.checkedInAt as Date, arrivalEvidenceEndsAt: data.arrivalEvidenceEndsAt as Date }),
    },
    auditEvent: { create: async ({ data }) => { audits.push(data); return data; } },
  };
  const res = await recordArrivalCheckIn({ depositRequestId: "dep_1", actorId: "g1", actorRole: "GUEST" }, { db, now: () => now });
  assert.equal(res.alreadyCheckedIn, false);
  assert.equal(res.deposit.status, "CHECKED_IN");
  assert.equal(res.deposit.arrivalEvidenceEndsAt?.toISOString(), "2026-12-04T16:10:00.000Z");
  assert.equal(audits.length, 1);
});
