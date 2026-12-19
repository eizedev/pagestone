// The page "Pagestone in a chain" (docs/concepts/chain.md): its request passes validation and
// renders as written, and the extraction tool's output on the page gives the same lines as the
// request's data set, mapped as the page's script maps it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRequest } from "../../src/engine/schema/parse.ts";
import { documentOf } from "./templates/examples.ts";
import { jsonBlocks } from "./docs-pages.ts";

const PAGE = "docs/concepts/chain.md";

interface Extracted {
  number: string;
  supplier: string;
  lines: { description: string; quantity: number; unit_price: number }[];
}

test("the chain page's request renders as written, with the total the page names", async () => {
  const [request] = await jsonBlocks(PAGE);
  const parsed = parseRequest(new TextEncoder().encode(JSON.stringify(request)));
  assert.ok("request" in parsed, JSON.stringify(parsed));
  const html = await documentOf(parsed.request);
  assert.match(html, /£2,338\.00/);
});

test("the chain page's extracted lines are the request's data set, as the script maps them", async () => {
  const [request, extracted] = (await jsonBlocks(PAGE)) as [
    { data: { content: string }[]; report: { title: string } },
    Extracted,
  ];
  assert.equal(request.report.title, `Invoice ${extracted.number} from ${extracted.supplier}`);
  // the script's jq: a header row, then each line with its amount, numbers unquoted
  const rows = extracted.lines.map(({ description, quantity, unit_price: price }) =>
    [description, quantity, price, quantity * price].join(","),
  );
  const csv = ["item,quantity,unit_price,amount", ...rows].join("\n") + "\n";
  assert.equal(request.data[0]?.content, csv);
});
