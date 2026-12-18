// A report's diagram blocks: counted against the print budget before any is drawn, drawn one
// after the other with the job's signal before the blocks render, and placed where they stand.
// A renderer stands in for the browser here; print.test.ts draws a real one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ReportTooLargeError } from "../../../src/engine/budget.ts";
import { DiagramError } from "../../../src/engine/diagram/errors.ts";
import { runJob } from "../../../src/engine/job.ts";
import type { MermaidRenderer } from "../../../src/engine/diagram/renderer.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { DiagramBlock, Report } from "../../../src/engine/schema/types.ts";
import { createCatalogue } from "../../../src/engine/templates/catalogue.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";

const CONTEXT = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };

const diagram = (name: string): DiagramBlock => ({
  type: "diagram",
  format: "mermaid",
  content: `flowchart LR\n  accTitle: ${name}\n  A --> B`,
});

/** Two diagrams: one in a section, one in the second column of a columns block after it. */
const REPORT: Report = {
  schemaVersion: 1,
  sections: [
    {
      blocks: [
        diagram("First"),
        {
          type: "columns",
          columns: [
            { blocks: [{ type: "heading", text: "Left" }] },
            { blocks: [diagram("Second")] },
          ],
        },
      ],
    },
  ],
};

/** A renderer that draws each source's accTitle as the SVG's title, and notes what it was given. */
function recording() {
  const calls: { source: string; signal: AbortSignal | undefined }[] = [];
  const renderer: MermaidRenderer = {
    renderMermaid(source, _limits, options) {
      calls.push({ source, signal: options?.signal });
      const title = /accTitle: (\w+)/.exec(source)?.[1] ?? "";
      return Promise.resolve(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>${title}</title><rect width="10" height="10"/></svg>`,
      );
    },
  };
  return { renderer, calls };
}

test("diagram blocks are drawn in their order, with the job's signal, and placed where they stand", async () => {
  const { renderer, calls } = recording();
  const html = await renderDocument({ report: REPORT }, CONTEXT, { mermaid: renderer });
  assert.equal(calls.length, 2);
  assert.match(calls[0]?.source ?? "", /First/);
  assert.match(calls[1]?.source ?? "", /Second/);
  assert.ok(calls.every(({ signal }) => signal instanceof AbortSignal));
  const placed = [...html.matchAll(/<img src="data:image\/svg\+xml;base64,[^"]+" alt="(\w+)">/g)];
  assert.deepEqual(
    placed.map((match) => match[1]),
    ["First", "Second"],
  );
  // the second stands in its column, after the heading of the first
  assert.ok(html.indexOf("Left") < html.indexOf('alt="Second"'));
});

test("diagram blocks over the budget fail before the first is drawn, at the block that went over", async () => {
  const { renderer, calls } = recording();
  await assert.rejects(
    renderDocument({ report: REPORT }, CONTEXT, { mermaid: renderer, budget: { diagrams: 1 } }),
    (error: unknown) => {
      assert.ok(error instanceof ReportTooLargeError);
      assert.equal(error.setting, "diagrams");
      assert.equal(error.path, "/sections/0/blocks/1/columns/1/blocks/0");
      return true;
    },
  );
  assert.equal(calls.length, 0);
});

test("diagram blocks that cannot be drawn fail with the place of their block", async () => {
  const failing: MermaidRenderer = {
    renderMermaid: (source) =>
      source.includes("Second")
        ? Promise.reject(new DiagramError("diagram-syntax", { line: 2 }))
        : recording().renderer.renderMermaid(source, {} as never),
  };
  await assert.rejects(renderDocument({ report: REPORT }, CONTEXT, { mermaid: failing }), {
    name: "DiagramError",
    code: "diagram-syntax",
    path: "/sections/0/blocks/1/columns/1/blocks/0",
    line: 2,
  });
});

test("diagram blocks need a renderer, which a report without one does not", async () => {
  await assert.rejects(renderDocument({ report: REPORT }, CONTEXT), TypeError);
  const plain: Report = {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "heading", text: "x" }] }],
  };
  assert.match(await renderDocument({ report: plain }, CONTEXT), /x/);
});

test("diagram blocks are not drawn for a template that places no blocks", async () => {
  const { renderer, calls } = recording();
  const catalogue = createCatalogue([
    {
      name: "plain",
      version: "1.0.0",
      fields: {},
      entry: "main.liquid",
      files: { "main.liquid": "done" },
    },
  ]);
  const input = { report: REPORT, template: "plain" };
  assert.equal(await renderDocument(input, CONTEXT, { mermaid: renderer, catalogue }), "done");
  assert.equal(calls.length, 0);
});

test("a diagram block placed twice in code is drawn once and counted twice", async () => {
  const { renderer, calls } = recording();
  const once = diagram("Twice");
  const twice: Report = { schemaVersion: 1, sections: [{ blocks: [once, once] }] };
  const html = await renderDocument({ report: twice }, CONTEXT, { mermaid: renderer });
  assert.equal(calls.length, 1);
  assert.equal(html.match(/alt="Twice"/g)?.length, 2);
  await assert.rejects(
    renderDocument({ report: twice }, CONTEXT, { mermaid: renderer, budget: { diagrams: 1 } }),
    { code: "report-too-large", path: "/sections/0/blocks/1" },
  );
});

test("a diagram that outlasts the job's time fails with the step diagrams", async () => {
  // a renderer that ends only when the job's signal aborts, as the Chromium engine does
  const waiting: MermaidRenderer = {
    renderMermaid: (_source, _limits, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => {
          reject(options.signal?.reason as Error);
        });
      }),
  };
  await assert.rejects(
    runJob((job) => renderDocument({ report: REPORT }, CONTEXT, { mermaid: waiting, job }), {
      timeoutMs: 50,
    }),
    { code: "job-timeout", step: "diagrams" },
  );
});
