import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

test("accessibility statement page exports Spanish metadata and a single h1", () => {
  const source = read("app/legal/accessibility/page.tsx");
  assert.match(source, /export const metadata/);
  assert.match(source, /Declaración de accesibilidad/);
  assert.equal(source.match(/<h1\b/g)?.length, 1);
});

test("accessibility statement does not publish an unconfirmed contact mailbox", () => {
  const source = read("app/legal/accessibility/page.tsx");
  assert.doesNotMatch(source, /mailto:/);
  assert.match(source, /pendiente de confirmación/);
});

test("legal footers and legal pages link to the accessibility statement", () => {
  for (const file of [
    "components/site-footer.tsx",
    "components/public-footer.tsx",
    "app/legal/terms/page.tsx",
    "app/legal/privacy/page.tsx",
  ]) {
    assert.match(read(file), /href="\/legal\/accessibility"/, `${file} must link to the statement`);
  }
});

test("guest forms declare autocomplete purposes for personal data fields (WCAG 1.3.5)", () => {
  const stayForm = read("components/stay-request-form.tsx");
  for (const token of ['autoComplete="name"', 'autoComplete="email"', 'autoComplete="tel"']) {
    assert.ok(stayForm.includes(token), `stay-request-form missing ${token}`);
  }
  const portal = read("components/guest-deposit-portal.tsx");
  assert.ok(portal.includes("autoComplete={autoComplete}"));
});

test("async status and error messages are exposed as live regions", () => {
  assert.match(read("components/guest-stay-requests.tsx"), /role="status"/);
  assert.match(read("components/guest-stay-requests.tsx"), /role="alert"/);
  assert.match(read("components/guest-deposit-portal.tsx"), /role="status"[^>]*>Cargando/);
});
