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
