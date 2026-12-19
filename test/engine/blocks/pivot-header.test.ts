// What a printed pivot fits on one line (#447), as docs/reference/blocks.md#wide-and-long-pivots
// says: month headers such as "2026-01" in proportional figures, and the columns of one value as
// wide as the widest of them, measured in the widths the text prints at. A count of characters and
// tabular figures in the headers broke them after the hyphen, and four-digit values on a landscape
// page from 18 columns.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { renderPdf, type RenderRequest } from "../../../src/engine/index.ts";
import { linesOf } from "../page-lines.ts";
import { testEngine } from "../pdf/trap.ts";
import { BY_MONTH, render } from "./pivot-helpers.ts";

const engine = testEngine({});
after(() => engine.close());

const REGIONS = ["East", "North", "South", "West"];

/** The value of a region and month: four digits, different in every cell. */
const orders = (r: number, m: number) => 1000 + r * 37 + m * 11;

/** `count` months from January 2026 on, as "2026-01". */
const monthsOf = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `${String(2026 + Math.floor(i / 12))}-${String((i % 12) + 1).padStart(2, "0")}`,
  );

/** The lines of a landscape report with a pivot of four regions by `count` months. */
async function landscapeLines(count: number): Promise<string[]> {
  const months = monthsOf(count);
  const rows = REGIONS.flatMap((region, r) =>
    months.map((month, m) => ({ region, month, orders: orders(r, m) })),
  );
  const request: RenderRequest = {
    schemaVersion: 1,
    template: "report-landscape",
    data: [{ name: "o", format: "json", content: JSON.stringify(rows) }],
    report: {
      schemaVersion: 1,
      sections: [
        {
          blocks: [
            {
              type: "pivot",
              data: "o",
              view: {
                rows: ["region"],
                cols: ["month"],
                values: [{ field: "orders", agg: "sum", label: "Orders" }],
              },
            },
          ],
        },
      ],
    },
  };
  return (await linesOf(await renderPdf(request, { engine }))).flat();
}

test("twelve month headers on a landscape page each print on one line", async () => {
  const lines = await landscapeLines(12);
  assert.ok(
    lines.some((line) => line.includes(monthsOf(12).join(""))),
    lines.slice(0, 4).join("\n"),
  );
});

test("eighteen columns of four-digit values on a landscape page print on one line each", async () => {
  const lines = await landscapeLines(18);
  const fmt = (n: number) => n.toLocaleString("en-US");
  for (const [r, region] of REGIONS.entries()) {
    const values = monthsOf(18).map((_, m) => fmt(orders(r, m)));
    assert.ok(
      lines.some((line) => line.startsWith(region + values.join(""))),
      lines.join("\n"),
    );
  }
});

test("the columns of each value are equally wide, as its widest", () => {
  const html = render({
    view: {
      ...BY_MONTH,
      values: [
        { field: "units", agg: "sum", label: "U" },
        { field: "price", agg: "sum", label: "P" },
      ],
    },
  });
  const widths = [...html.matchAll(/<col style="width: ([\d.]+)%">/g)].map(([, w]) => w);
  // a row label, then January and February with units and price each, then the totals of both.
  // Units: up to 1,204 in January, only 8 in February; price: up to 1.60 in January, 12.25 in
  // February
  assert.equal(widths.length, 7);
  const [, janUnits, janPrice, febUnits, febPrice] = widths;
  assert.equal(janUnits, febUnits);
  assert.equal(janPrice, febPrice);
});
