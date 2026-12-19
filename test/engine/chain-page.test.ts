// The page "Pagestone in a chain" (docs/concepts/chain.md). Its first JSON block is the request,
// which passes validation and renders as written with the total the page names. Its second is the
// extraction tool's output, which gives the request's title and line items when mapped as the
// page's jq maps it. The mapping is written again here, not run with jq, so a change to the page's
// jq needs the same change below.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRequest } from "../../src/engine/schema/parse.ts";
import { documentOf } from "./templates/examples.ts";
import { jsonBlocks } from "./docs-pages.ts";

const PAGE = "docs/concepts/chain.md";

interface Extracted {
  number: string;
  supplier: string;
  lines: { description: string; quantity: number; unit_price: number; vat: number }[];
}

interface PageRequest {
  report: { title: string; sections: { blocks: { type: string; items?: unknown[] }[] }[] };
}

test("the chain page's request renders as written, with the total the page names", async () => {
  const [request] = await jsonBlocks(PAGE);
  const parsed = parseRequest(new TextEncoder().encode(JSON.stringify(request)));
  assert.ok("request" in parsed, JSON.stringify(parsed));
  const html = await documentOf(parsed.request);
  assert.match(html, /£2,805\.60/);
});

test("the chain page's extracted invoice gives the request's title and items, as its jq maps it", async () => {
  const [request, extracted] = (await jsonBlocks(PAGE)) as [PageRequest, Extracted];
  assert.equal(request.report.title, `Invoice ${extracted.number} from ${extracted.supplier}`);
  // the block the jq fills: .report.sections[0].blocks[1]
  const block = request.report.sections[0]?.blocks[1];
  assert.equal(block?.type, "lineitems");
  const items = extracted.lines.map(({ description, quantity, unit_price, vat }) => ({
    description,
    quantity,
    unitPrice: unit_price,
    taxRate: vat,
  }));
  assert.deepEqual(block.items, items);
});
