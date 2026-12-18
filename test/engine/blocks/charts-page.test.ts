// The charts page: its example is a complete request with one chart of each type, which passes
// validation and draws every chart from its own data set, as a render reads it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHART_TYPES } from "../../../src/engine/charts/spec.ts";
import { parseRequest } from "../../../src/engine/schema/parse.ts";
import { documentOf } from "../templates/examples.ts";
import { read } from "../docs-pages.ts";

const PAGE = "docs/concepts/charts.md";

test("the charts page's example renders one chart of each type, as written", async () => {
  const examples = [...(await read(PAGE)).matchAll(/```json\n([\s\S]*?)```/g)];
  assert.equal(examples.length, 1, "one example on the page");
  const parsed = parseRequest(new TextEncoder().encode(examples[0]?.[1] ?? ""));
  assert.ok("request" in parsed, JSON.stringify(parsed));
  const { request } = parsed;
  const blocks = request.report.sections.flatMap((section) => section.blocks);
  const types = blocks.map((block) => (block.type === "chart" ? block.chart : block.type));
  assert.deepEqual(types, [...CHART_TYPES]);
  const html = await documentOf(request);
  assert.equal(html.match(/<div class="ps-chart"><svg /g)?.length, CHART_TYPES.length);
});
