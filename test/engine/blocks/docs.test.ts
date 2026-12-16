// The blocks page: every block type has an example there, and every example passes the schema
// and renders to what the page says it prints.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  jsonReader,
  renderBlock,
  resolveLocale,
  validateReport,
  type Block,
} from "../../../src/engine/index.ts";
import { BLOCK_TYPES } from "../../../src/engine/schema/blocks/index.ts";
import { jsonBlocks } from "../docs-pages.ts";
import { rows } from "./helpers.ts";

const PAGE = "docs/reference/blocks.md";

test("every block type has an example on the blocks page that validates and renders", async () => {
  const examples = await jsonBlocks(PAGE);
  // the page's one data set is the one its table example names
  const data = examples.find(Array.isArray);
  const services = jsonReader.read(JSON.stringify(data), { types: { checked: "date" } });
  const context = {
    locale: resolveLocale(),
    data: (name: string) => new Map([["services", services]]).get(name),
  };
  const blocks = examples.filter((example): example is Block => !Array.isArray(example));
  const report = { schemaVersion: 1, sections: [{ blocks }] };
  assert.deepEqual(validateReport(report), { valid: true, value: report });
  const shown = new Map(blocks.map((block) => [block.type, renderBlock(block, context)]));
  assert.deepEqual([...shown.keys()].sort(), [...BLOCK_TYPES].sort());

  // what the page says the key figure and the table print
  assert.match(shown.get("kpi") ?? "", /99\.95%.*Target 99\.90% .*\+0\.05%/);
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
});
