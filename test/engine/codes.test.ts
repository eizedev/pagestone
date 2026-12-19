// The catalogue of codes: the reference page is what scripts/codes.ts writes from it, each entry
// links a page that exists, a problem links its code's entry, and a near miss finds the code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";
import { PAGE, pageWith } from "../../scripts/codes.ts";
import {
  CODES,
  codeDocs,
  DEFAULT_BRANDING,
  describeError,
  nearestCodes,
  PdfEngineError,
  type PdfEngineErrorCode,
  resolveBranding,
  sitePage,
  TemplateError,
  withCodeDocs,
} from "../../src/engine/index.ts";

const docs = new URL("../../docs/", import.meta.url);

/** The anchors of a docs page: its headings as the table of contents makes them, and given ids. */
function anchors(page: string): Set<string> {
  const text = readFileSync(new URL(page, docs), "utf8");
  const found = new Set<string>();
  for (const [, heading = ""] of text.matchAll(/^#{2,4} (.+)$/gm)) {
    const given = /\{ #([a-z0-9-]+) \}$/.exec(heading)?.[1];
    found.add(
      given ??
        heading
          .toLowerCase()
          .replace(/[^a-z0-9 -]/g, "")
          .replace(/ /g, "-"),
    );
  }
  return found;
}

suite("the catalogue of codes", () => {
  test("the committed page is what scripts/codes.ts writes (npm run codes)", () => {
    const page = readFileSync(PAGE, "utf8");
    assert.equal(page, pageWith(page));
  });

  test("each entry says what happened and what to do, and links a page that exists", () => {
    for (const [code, entry] of Object.entries(CODES)) {
      assert.match(code, /^[a-z][a-z0-9-]*$/, code);
      assert.match(entry.meaning, /\.$/, code);
      assert.match(entry.action, /\.$/, code);
      const [page = "", anchor] = (entry.see ?? "").split("#");
      assert.ok(page.endsWith(".md"), `${code}: ${page}`);
      if (anchor !== undefined) assert.ok(anchors(page).has(anchor), `${code}: ${entry.see ?? ""}`);
    }
  });

  test("a print engine's code is a fault exactly when the engine failed on its own", () => {
    for (const [code, entry] of Object.entries(CODES).filter(([, e]) => e.area === "printing")) {
      const cause = describeError(new PdfEngineError(code as PdfEngineErrorCode, "x"))?.cause;
      assert.equal(entry.level === "fault", cause === "engine", code);
    }
  });

  test("exactly the warnings have the level warning", () => {
    for (const [code, entry] of Object.entries(CODES)) {
      assert.equal(entry.level === "warning", entry.area === "warnings", code);
    }
  });

  test("a diagram's or a template's code links the section about its cause, not the one that links back", () => {
    // the errors sections of these pages only point to the problems page for what each code means
    const back = new Set(["concepts/diagrams.md#errors", "concepts/templates.md#errors"]);
    for (const [code, entry] of Object.entries(CODES)) {
      assert.ok(!back.has(entry.see ?? ""), code);
    }
  });

  test("a docs page's address is the one the site publishes", () => {
    assert.equal(sitePage("concepts/printing.md#the-sandbox"), "concepts/printing/#the-sandbox");
    assert.equal(sitePage("concepts/index.md#the-time-limit"), "concepts/#the-time-limit");
    assert.equal(sitePage("reference/problems.md"), "reference/problems/");
  });
});

suite("the links to a code's entry", () => {
  const entry = "https://pagestone.dev/reference/problems/#template-unknown";

  test("a problem links its code's entry under the docs base, and none without docs links", () => {
    assert.equal(describeError(new TemplateError("template-unknown", "x"))?.docs, entry);
    const off = resolveBranding({ docsUrl: null });
    assert.equal(describeError(new TemplateError("template-unknown", "x"), off)?.docs, undefined);
    assert.equal(codeDocs(off, "template-unknown"), undefined);
  });

  test("a problem keeps the page of its own fix, and a name that is no code gets no link", () => {
    const own = { code: "launch", docs: "https://example.test/fix" };
    assert.deepEqual(withCodeDocs(own, DEFAULT_BRANDING), own);
    assert.deepEqual(withCodeDocs({ code: "EACCES" }, DEFAULT_BRANDING), { code: "EACCES" });
    // an inherited name is no code
    assert.equal(codeDocs(DEFAULT_BRANDING, "toString"), undefined);
  });
});

suite("nearestCodes", () => {
  test("names the codes a near miss means, nearest first, and none for a name far from all", () => {
    assert.deepEqual(nearestCodes("chart-label-skipped").slice(0, 1), ["chart-labels-skipped"]);
    assert.deepEqual(nearestCodes("timeout").slice(0, 1), ["timeout"]);
    assert.deepEqual(nearestCodes("zzzzzzzzzzzz"), []);
    // a code's start lists the codes it begins, though they are far in edits
    assert.deepEqual(nearestCodes("chart-labels"), [
      "chart-labels-ambiguous",
      "chart-labels-skipped",
    ]);
    assert.deepEqual(nearestCodes("ch"), []);
    // at most three, nearest first
    assert.deepEqual(nearestCodes("block-valu"), ["block-value", "block-view", "block-image"]);
    assert.deepEqual(nearestCodes("toString"), []);
    assert.deepEqual(nearestCodes("__proto__"), []);
    assert.deepEqual(nearestCodes("x".repeat(10_000)), []);
  });
});
