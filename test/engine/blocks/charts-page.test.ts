// The chart example page: its request is a complete one with one chart of each type, which passes
// validation and draws every chart from its own data set, as a render reads it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHART_TYPES } from "../../../src/engine/charts/spec.ts";
import { parseRequest } from "../../../src/engine/schema/parse.ts";
import { documentOf } from "../templates/examples.ts";
import { jsonBlocks } from "../docs-pages.ts";

const PAGE = "docs/concepts/chart-example.md";

test("the chart example renders one chart of each type, as written", async () => {
  const examples = await jsonBlocks(PAGE);
  assert.equal(examples.length, 1, "one example on the page");
  const parsed = parseRequest(new TextEncoder().encode(JSON.stringify(examples[0])));
  assert.ok("request" in parsed, JSON.stringify(parsed));
  const { request } = parsed;
  const blocks = request.report.sections.flatMap((section) => section.blocks);
  const types = blocks.map((block) => (block.type === "chart" ? block.chart : block.type));
  assert.deepEqual(types, [...CHART_TYPES]);
  const html = await documentOf(request);
  assert.equal(html.match(/<div class="ps-chart"><svg /g)?.length, CHART_TYPES.length);
});
