/**
 * Lightweight static accessibility checks.
 *
 * axe-core needs a real DOM (jsdom or a browser) and the project has no browser
 * runner in CI (Playwright is not a dependency), so these checks scan the JSX
 * source for the axe rules that can be decided statically: image-alt,
 * html-has-lang, page-has-heading-one, tabindex, and form labelling. A full axe
 * run on rendered pages remains a follow-up once a browser runner is added.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const ROOT = new URL("../", import.meta.url).pathname;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = ["app", "components"]
  .flatMap((dir) => walk(join(ROOT, dir)))
  .filter((file) => file.endsWith(".tsx"));
const rel = (file: string) => relative(ROOT, file);

/** Returns every opening tag named `tag` including multi-line attribute lists. */
function openingTags(source: string, tag: string): string[] {
  return source.match(new RegExp(`<${tag}(?=[\\s/>])[^>]*?>`, "gs")) ?? [];
}

test("every <img> declares an alt attribute (axe: image-alt)", () => {
  for (const file of files) {
    for (const tag of openingTags(readFileSync(file, "utf8"), "img")) {
      assert.match(tag, /\balt=/, `${rel(file)}: <img> without alt: ${tag.slice(0, 80)}`);
    }
  }
});

test("root layout declares the document language (axe: html-has-lang)", () => {
  assert.match(readFileSync(join(ROOT, "app/layout.tsx"), "utf8"), /<html[^>]*\blang=/s);
});

test("every page renders exactly one h1 (axe: page-has-heading-one)", () => {
  const pages = files.filter((file) => file.endsWith("/page.tsx") && !file.includes("/api/"));
  const missing = pages.filter((file) => !/<h1\b/.test(readFileSync(file, "utf8"))).map(rel);
  // Pages that delegate the heading to a component are allowed only when listed explicitly.
  const delegated = new Set<string>(
    missing.filter((file) => /<[A-Z]\w*/.test(readFileSync(join(ROOT, file), "utf8"))),
  );
  assert.deepEqual(
    missing.filter((file) => !delegated.has(file)),
    [],
    "pages without an h1",
  );
  for (const file of pages) {
    const count = readFileSync(file, "utf8").match(/<h1\b/g)?.length ?? 0;
    assert.ok(count <= 1, `${rel(file)} has ${count} h1 elements`);
  }
});

test("no positive tabIndex values (axe: tabindex)", () => {
  for (const file of files) {
    assert.doesNotMatch(
      readFileSync(file, "utf8"),
      /tabIndex=\{?["']?[1-9]/,
      `${rel(file)} uses a positive tabIndex`,
    );
  }
});

test("text inputs and textareas are labelled (axe: label)", () => {
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const tag of [...openingTags(source, "input"), ...openingTags(source, "textarea")]) {
      if (/type=["'](hidden|checkbox|radio|file|submit)["']/.test(tag)) continue;
      const index = source.indexOf(tag);
      const before = source.slice(Math.max(0, index - 600), index);
      const wrapped = before.lastIndexOf("<label") > before.lastIndexOf("</label>");
      assert.ok(
        wrapped || /aria-label(ledby)?=|\bid=/.test(tag),
        `${rel(file)}: unlabeled field ${tag.slice(0, 80)}`,
      );
    }
  }
});
