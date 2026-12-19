// TEMPORARY: measures what a pivot fits on one line on Linux, for #447. Removed before merge.
import { after, test } from "node:test";
import { renderPdf, type RenderRequest } from "../../../src/engine/index.ts";
import { linesOf } from "../page-lines.ts";
import { testEngine } from "../pdf/trap.ts";

const engine = testEngine({});
after(() => engine.close());
const regions = ["East", "North", "South", "West"];
const fmt = (n: number) => n.toLocaleString("en-US");

async function check(cols: number, base: number, template: string): Promise<string> {
  const months = Array.from(
    { length: cols },
    (_, i) => `${String(2026 + Math.floor(i / 12))}-${String((i % 12) + 1).padStart(2, "0")}`,
  );
  const value = (r: number, m: number) => base + r * 37 + m * 11;
  const rows = regions.flatMap((region, r) =>
    months.map((month, m) => ({ region, month, orders: value(r, m) })),
  );
  const request = {
    schemaVersion: 1,
    template,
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
  } as RenderRequest;
  const lines = (await linesOf(await renderPdf(request, { engine }))).flat();
  const header = lines.some((l) => l.includes(months.join("")));
  const body = regions.every((region, r) =>
    lines.some((l) => l.startsWith(region + months.map((_, m) => fmt(value(r, m))).join(""))),
  );
  return `${header ? "H" : "h"}${body ? "B" : "b"}`;
}

test("TEMPORARY measurement for #447", async () => {
  for (const template of ["report", "report-landscape"]) {
    for (const base of [1000, 10000]) {
      const out: string[] = [];
      for (let cols = 6; cols <= (template === "report" ? 12 : 18); cols++) {
        out.push(`${String(cols)}:${await check(cols, base, template)}`);
      }
      console.log("MEASURE", template, base, out.join(" "));
    }
  }
});
