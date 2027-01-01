// The blocks pages: every block type has an example on the blocks page or the layout blocks page,
// and every example passes the schema and renders to what the page says it prints.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  jsonReader,
  renderBlock,
  resolveLocale,
  validateReport,
  type Block,
  type BlockContext,
} from "../../../src/engine/index.ts";
import { BLOCK_TYPES } from "../../../src/engine/schema/blocks/index.ts";
import { jsonBlocks } from "../docs-pages.ts";
import { rows } from "./helpers.ts";

const PAGES = ["docs/reference/blocks.md", "docs/reference/layout-blocks.md"];

/** The texts of a chart's SVG, in order. */
const texts = (html: string) => [...html.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, t]) => t);

/**
 * The chart example prints a bar for each service, under its name, with its incidents on it: the
 * same chart without labels has the names and the axis, and only those three numbers fewer.
 */
function assertBars(blocks: readonly Block[], context: BlockContext): void {
  const chart = blocks.find((block) => block.type === "chart");
  assert.ok(chart);
  const shown = texts(renderBlock(chart, context));
  for (const service of ["Web", "Mail", "Item 10"]) assert.ok(shown.includes(service));
  const unlabelled = texts(renderBlock({ ...chart, labels: false }, context));
  const extra = [...shown];
  for (const text of unlabelled) extra.splice(extra.indexOf(text), 1);
  assert.deepEqual(extra.sort(), ["0", "1", "4"]);
}

test("every block type has an example on the blocks pages that validates and renders", async () => {
  const examples = (await Promise.all(PAGES.map(jsonBlocks))).flat();
  // the page's one data set is the one its table example names
  const data = examples.find(Array.isArray);
  const services = jsonReader.read(JSON.stringify(data), { types: { checked: "date" } });
  // a diagram is drawn in a browser before the blocks render; the Mermaid tests draw the real one
  const drawn = '<img src="data:image/svg+xml;base64,PHN2Zy8+" alt="Order flow">';
  const context = {
    locale: resolveLocale(),
    data: (name: string) => new Map([["services", services]]).get(name),
    diagram: () => drawn,
  };
  const blocks = examples.filter((example): example is Block => !Array.isArray(example));
  const report = { schemaVersion: 1, sections: [{ blocks }] };
  assert.deepEqual(validateReport(report), { valid: true, value: report });
  const shown = new Map(blocks.map((block) => [block.type, renderBlock(block, context)]));
  assert.equal(shown.size, blocks.length, "one example of each block type");
  assert.deepEqual([...shown.keys()].sort(), [...BLOCK_TYPES].sort());

  // what the page says the key figure and the table print
  assert.match(shown.get("kpi") ?? "", /kpi-met.*99\.95%.*Target 99\.90%.*kpi-mark.*\+0\.05</);
  const table = shown.get("table") ?? "";
  // the heading row and three rows of data, then the total row
  assert.equal(table.match(/<tr>/g)?.length, 4);
  assert.match(table, /<tbody><tr><td>Item 10<\/td>/);
  assert.match(table, /<tr class="ps-table-total"><td>Total<\/td><td[^>]*><\/td><td[^>]*>5<\/td>/);

  // what the page says the pivot prints
  assert.deepEqual(rows(shown.get("pivot") ?? ""), [
    "Nov 2026|0|99.99%",
    "Dec 2026|5|99.73%",
    "All months|5|99.81%",
  ]);

  // the picture and the drawing as images at the widths the page gives
  assert.match(
    shown.get("image") ?? "",
    /<img src="data:image\/png;base64,[^"]+" alt="Company logo" style="width: 25%">/,
  );
  assert.match(
    shown.get("svg") ?? "",
    /<img src="data:image\/svg\+xml;base64,[^"]+" alt="Blue bar" style="width: 50%">/,
  );

  assert.equal(shown.get("diagram"), `<div class="ps-image">${drawn}</div>`);
  assertBars(blocks, context);

  // the pairs, and the line items with their sums
  assert.match(
    shown.get("keyvalue") ?? "",
    /<dd>2026-0042<\/dd>.*<dd>December 1, 2026<\/dd>.*<dd>€1,144\.97<\/dd>/,
  );
  assert.deepEqual(rows(shown.get("lineitems") ?? ""), [
    "Consulting|8 h|€120.00|19%|€960.00",
    "Book|3|€0.335|7%|€1.01",
    "Net|€961.01",
    "VAT 7% on €1.01|€0.07",
    "VAT 19% on €960.00|€182.40",
    "Total|€1,143.48",
  ]);
  // the address takes two thirds of the width
  assert.match(shown.get("columns") ?? "", /minmax\(0, 2fr\) minmax\(0, 1fr\)/);
});
