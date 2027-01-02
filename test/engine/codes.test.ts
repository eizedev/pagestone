// The catalogue of codes: the reference page is what scripts/codes.ts writes from it, each entry
// links a page that exists, a problem links its code's entry, and a near miss finds the code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";
import { PAGE, pageWith } from "../../scripts/codes.ts";
import {
  CODES,
  type Code,
  codeDocs,
  DEFAULT_BRANDING,
  describeError,
  nearestCodes,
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

  test("each code names what it is about and what went wrong, and its area where words repeat", () => {
    // a bare word such as `value` would sit beside `block-value` and `chart-value`: the engine's
    // areas name their subject first (decision 0010). The request's, the server's and the command
    // line's areas say which program answers, so their codes name their own subject instead.
    const prefixes: Partial<Record<string, RegExp>> = {
      data: /^data-/,
      blocks: /^(?:block|chart|text|diagram)-/,
      warnings:
        /^(?:data|chart|text|diagram|pie|gauge|table|columns|section|value|report|page|design)-/,
      templates: /^template-/,
      printing: /^(?:print|browser|pdf)-/,
    };
    for (const [code, entry] of Object.entries(CODES)) {
      assert.match(code, /^[a-z0-9]+(?:-[a-z0-9]+)+$/, `${code}: at least two words`);
      assert.match(code, prefixes[entry.area] ?? /^/, `${code}: the prefix of ${entry.area}`);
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

suite("the exit code and the status of each code", () => {
  test("an error names its exit code or its status, and agrees with its level; a warning neither", () => {
    // only an MCP tool answers with them: no exit code, and no REST answer
    const mcpOnly = new Set(["schema-block-unknown"]);
    for (const [code, entry] of Object.entries(CODES)) {
      const { exit, status, level } = entry;
      if (level === "warning" || mcpOnly.has(code)) {
        assert.deepEqual([exit, status], [undefined, undefined], code);
        continue;
      }
      assert.ok(
        exit !== undefined || status !== undefined,
        `${code}: an exit code or a status, or add it to mcpOnly if only an MCP tool answers with it`,
      );
      // critical: exit 1 to 3 or a 4xx answer; fault: exit 4 or 5 or a 5xx answer (entry.ts)
      if (exit !== undefined)
        assert.equal(exit >= 4, level === "fault", `${code}: exit ${String(exit)}`);
      if (status !== undefined)
        assert.equal(status >= 500, level === "fault", `${code}: ${String(status)}`);
    }
  });

  test("the engine's codes answer by whose problem they are: 1 and 422, or 4 and 503", () => {
    // the request's codes of the HTTP body itself are the REST server's alone
    const own = new Set(["request-syntax", "request-too-large", "request-media-type"]);
    const engine = new Set(["request", "data", "blocks", "templates", "printing"]);
    for (const [code, entry] of Object.entries(CODES)) {
      if (!engine.has(entry.area) || own.has(code)) continue;
      const expected = entry.level === "fault" ? [4, 503] : [1, 422];
      assert.deepEqual([entry.exit, entry.status], expected, code);
    }
    // a worker or a page of the engine that crashed is the engine's failure, whatever it ran (#647)
    for (const code of ["print-crash", "template-crash", "diagram-aborted"] as const) {
      const { level, exit, status } = CODES[code];
      assert.deepEqual([level, exit, status], ["fault", 4, 503], code);
    }
    assert.deepEqual(
      [...own].map((code) => [CODES[code as Code].exit, CODES[code as Code].status]),
      [
        [1, 400],
        [undefined, 413],
        [undefined, 415],
      ],
    );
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
    const own = { code: "browser-launch", docs: "https://example.test/fix" };
    assert.deepEqual(withCodeDocs(own, DEFAULT_BRANDING), own);
    assert.deepEqual(withCodeDocs({ code: "EACCES" }, DEFAULT_BRANDING), { code: "EACCES" });
    // an inherited name is no code
    assert.equal(codeDocs(DEFAULT_BRANDING, "toString"), undefined);
  });
});

suite("nearestCodes", () => {
  test("names the codes a near miss means, nearest first, and none for a name far from all", () => {
    assert.deepEqual(nearestCodes("chart-label-skipped").slice(0, 1), ["chart-labels-skipped"]);
    assert.deepEqual(nearestCodes("print-timeout").slice(0, 1), ["print-timeout"]);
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
