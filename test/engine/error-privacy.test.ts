// What a render's errors tell carries no customer data: a request that fails in each step, with a
// marker in its data values and texts, gives an error whose description, message, causes and
// stacks never hold the marker. Those are what a caller is told and what a log would write.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  createChromiumEngine,
  describeError,
  renderPdf,
  validateRequest,
  type ChromiumEngine,
  type RenderOptions,
} from "../../src/engine/index.ts";

/** A value no message would hold by chance. */
const MARKER = "Zq7mkR";

/** A valid request of one section with these blocks and data sets. */
function request(blocks: object[], data: object[] = []) {
  const document = {
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks }] },
    data,
  };
  const checked = validateRequest(document);
  assert.ok(checked.valid, JSON.stringify(checked));
  return checked.value;
}

/** Every text an error carries: its message and stack, and those of its causes. */
function textsOf(error: unknown): string[] {
  const texts: string[] = [];
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    texts.push(at.message, at.stack ?? "");
  }
  return texts;
}

const csv = (content: string) => ({ name: "rows", format: "csv", content });
const table = (extra: object = {}) => ({ type: "table", data: "rows", ...extra });
const rows = `service,value\n${MARKER} mail,${MARKER}\n${MARKER} web,${MARKER}\n`;

const CASES: Record<
  string,
  { blocks: object[]; data?: object[]; options?: Partial<RenderOptions> }
> = {
  "a value of a CSV that never closes its quote": {
    blocks: [table()],
    data: [csv(`service,value\n"${MARKER},1\n`)],
  },
  "JSON data that breaks off": {
    blocks: [table()],
    data: [{ name: "rows", format: "json", content: `[{"value": "${MARKER}"` }],
  },
  "a value that is not of its declared type": {
    blocks: [table()],
    data: [{ ...csv(rows), types: [{ column: "value", type: "number" }] }],
  },
  "a total over values that are no numbers": {
    blocks: [table({ total: { label: "Total", columns: ["value"] } })],
    data: [csv(rows)],
  },
  "a table over its block limit": {
    blocks: [table()],
    data: [csv(rows)],
    options: { blockLimits: { tableRows: 1 } },
  },
  "a report over its print budget": {
    blocks: [table()],
    data: [csv(rows)],
    options: { budget: { printedCells: 1 } },
  },
  "a text block nested too deep": {
    blocks: [{ type: "text", format: "html", content: `${"<div>".repeat(101)}${MARKER}` }],
  },
  "a diagram Mermaid cannot read": {
    blocks: [
      {
        type: "diagram",
        format: "mermaid",
        content: `flowchart LR\n  A[${MARKER}] -->> ((${MARKER}`,
      },
    ],
  },
};

let engine: ChromiumEngine;
before(() => {
  engine = createChromiumEngine();
});
after(async () => {
  await engine.close();
});

for (const [name, { blocks, data, options }] of Object.entries(CASES)) {
  test(`${name}: the error holds no value of the request`, async () => {
    const failure = await renderPdf(request(blocks, data), {
      engine,
      mermaid: engine,
      ...options,
    }).then(
      () => assert.fail("the render did not fail"),
      (error: unknown) => error,
    );
    const problem = describeError(failure);
    assert.ok(problem, `not an engine error: ${String(failure)}`);
    for (const text of [JSON.stringify(problem), ...textsOf(failure)]) {
      assert.ok(!text.includes(MARKER), `${problem.code}: ${text}`);
    }
  });
}
