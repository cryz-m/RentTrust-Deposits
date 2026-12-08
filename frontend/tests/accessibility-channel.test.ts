import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ACCESSIBILITY_FEATURE_OPTIONS,
  addBusinessDays,
  parseAccessibilityRequest,
} from "../lib/accessibility.ts";
import { getRateLimitRule } from "../lib/rate-limit.ts";
import {
  AccessibilityRequestError,
  createAccessibilityRequest,
  type AccessibilityRequestDeps,
} from "../server/accessibility/service.ts";
import { toPublicProperty } from "../server/catalog/service.ts";
import { renderNotificationEmail } from "../server/notifications/templates.ts";

const read = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

const VALID = { name: "Ana", email: "Ana@Example.test", message: "Necesito rampa para ingresar." };

test("parseAccessibilityRequest normalizes valid input and rejects bad payloads", () => {
  assert.deepEqual(parseAccessibilityRequest({ ...VALID, propertyId: " p1 " }), {
    name: "Ana",
    email: "ana@example.test",
    message: "Necesito rampa para ingresar.",
    propertyId: "p1",
  });
  assert.equal(parseAccessibilityRequest(VALID).propertyId, null);
  for (const body of [
    null,
    [],
    "x",
    { ...VALID, name: "" },
    { ...VALID, email: "nope" },
    { ...VALID, message: "corto" },
    { ...VALID, message: "x".repeat(2001) },
    { ...VALID, name: 5 },
  ]) {
    assert.throws(() => parseAccessibilityRequest(body), JSON.stringify(body));
  }
});

test("addBusinessDays skips weekends", () => {
  // Friday 2026-12-04 + 5 business days = Friday 2026-12-11.
  assert.equal(
    addBusinessDays(new Date("2026-12-04T12:00:00Z"), 5).toISOString().slice(0, 10),
    "2026-12-11",
  );
  // Saturday 2026-12-05 + 1 business day = Monday 2026-12-07.
  assert.equal(
    addBusinessDays(new Date("2026-12-05T12:00:00Z"), 1).toISOString().slice(0, 10),
    "2026-12-07",
  );
});

function harness(overrides: Partial<AccessibilityRequestDeps> = {}) {
  const rows: Array<Record<string, unknown>> = [];
  const emails: Array<{ to: string; template: string; data: Record<string, string> }> = [];
  const deps: AccessibilityRequestDeps = {
    now: () => new Date("2026-12-04T12:00:00Z"),
    contactEmail: "support@example.test",
    db: {
      accessibilityRequest: {
        create: async ({ data }) => {
          rows.push(data);
          return { id: "ar_1", respondBy: data.respondBy as Date };
        },
      },
    },
    notify: async (n) => {
      emails.push(n);
    },
    ...overrides,
  };
  return { deps, rows, emails };
}

test("createAccessibilityRequest stores the request with a 5 business day deadline and emails support", async () => {
  const h = harness();
  const result = await createAccessibilityRequest(VALID, h.deps);
  assert.equal(result.id, "ar_1");
  assert.equal(result.respondBy.slice(0, 10), "2026-12-11");
  assert.equal(h.rows.length, 1);
  assert.equal(h.rows[0].email, "ana@example.test");
  assert.equal(h.emails.length, 1);
  assert.equal(h.emails[0].to, "support@example.test");
  assert.equal(h.emails[0].template, "ACCESSIBILITY_REQUEST_RECEIVED");
});

test("createAccessibilityRequest rejects invalid input with 400 and stores nothing", async () => {
  const h = harness();
  await assert.rejects(
    () => createAccessibilityRequest({ ...VALID, email: "bad" }, h.deps),
    (error: unknown) => error instanceof AccessibilityRequestError && error.status === 400,
  );
  assert.equal(h.rows.length, 0);
  assert.equal(h.emails.length, 0);
});

test("a missing mailbox or a failing notification never loses the stored request", async () => {
  const noMail = harness({ contactEmail: null });
  await createAccessibilityRequest(VALID, noMail.deps);
  assert.equal(noMail.rows.length, 1);
  assert.equal(noMail.emails.length, 0);

  const failing = harness({
    notify: async () => {
      throw new Error("provider down");
    },
  });
  await createAccessibilityRequest(VALID, failing.deps);
  assert.equal(failing.rows.length, 1);
});

test("accessibility request email renders in both locales and escapes user text", () => {
  for (const locale of ["es", "en"] as const) {
    const email = renderNotificationEmail({
      template: "ACCESSIBILITY_REQUEST_RECEIVED",
      locale,
      data: {
        guestName: "Ana",
        contactEmail: "a@x.test",
        message: "<script>x</script>",
        respondBy: "2026-12-11",
      },
    });
    assert.ok(email.subject.length > 0);
    assert.ok(!email.html.includes("<script>"));
    assert.ok(email.text.includes("2026-12-11"));
  }
});

test("the public accommodation endpoint is rate limited", () => {
  const rule = getRateLimitRule("/api/public/accessibility-requests");
  assert.ok(rule);
  assert.equal(rule.kind, "api");
  assert.ok(rule.policy.limit <= 10);
  assert.match(read("middleware.ts"), /"\/api\/public\/accessibility-requests"/);
});

test("public property DTO exposes accessibility features and notes for the property page", () => {
  const base = {
    id: "p",
    hostId: "h",
    name: "Casa",
    type: "AIRBNB",
    description: null,
    address: null,
    currency: "USD",
    defaultDepositAmount: null,
    reviewWindowHours: 48,
    isActive: true,
    isPublic: true,
  };
  assert.deepEqual(toPublicProperty(base).accessibility, { features: [], notes: null });
  assert.deepEqual(
    toPublicProperty({ ...base, accessibilityFeatures: ["Ascensor"], accessibilityNotes: "Piso 2" })
      .accessibility,
    { features: ["Ascensor"], notes: "Piso 2" },
  );
  const page = read("app/propiedades/[id]/page.tsx");
  assert.match(page, /property\.accessibility\.features/);
});

test("host forms use the optional accessibility checklist instead of comma-separated text", () => {
  assert.ok(ACCESSIBILITY_FEATURE_OPTIONS.includes("Acceso sin escalones"));
  assert.ok(ACCESSIBILITY_FEATURE_OPTIONS.includes("Baño adaptado"));
  assert.ok(ACCESSIBILITY_FEATURE_OPTIONS.includes("Ascensor"));
  assert.ok(ACCESSIBILITY_FEATURE_OPTIONS.includes("Puertas anchas"));
  for (const file of [
    "components/properties-manager.tsx",
    "components/host-onboarding-manager.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /<AccessibilityChecklist/, file);
    assert.doesNotMatch(source, /separadas por coma/, file);
  }
  assert.match(read("components/accessibility-checklist.tsx"), /<fieldset/);
});

test("accessibility statement embeds the request form and states the 5 business day SLA", () => {
  const page = read("app/legal/accessibility/page.tsx");
  assert.match(page, /<AccessibilityRequestForm/);
  assert.match(page, /5 días hábiles/);
  assert.match(
    read("components/accessibility-request-form.tsx"),
    /\/api\/public\/accessibility-requests/,
  );
});
