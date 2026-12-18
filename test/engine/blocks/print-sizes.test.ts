// The sizes text prints at in the PDF (#283): the smallest text of a report, a chart's labels in a
// column, a KPI's label, the page's header and number, prints at 7.5 pt in the default design, and
// a chart in a column keeps that size because it is drawn at the column's width, not scaled down.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderPdf } from "../../../src/engine/index.ts";
import type { RenderRequest } from "../../../src/engine/schema/types.ts";
import { testEngine } from "../pdf/trap.ts";

const engine = testEngine({});
after(() => engine.close());

/** Each text of the PDF, without its spaces, with the size it prints at, in points. */
async function sizes(pdf: Uint8Array): Promise<{ text: string; size: number }[]> {
  const task = getDocument({ data: pdf.slice(), useSystemFonts: false });
  const document = await task.promise;
  const found: { text: string; size: number }[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    for (const item of (await page.getTextContent()).items) {
      if (!("str" in item) || item.str.trim() === "") continue;
      const [, , c = 0, d = 0] = item.transform as number[];
      // without spaces: on Linux, pdf.js splits a kerned word, such as "O pe n e d"
      found.push({ text: item.str.replace(/\s+/g, ""), size: Math.hypot(c, d) });
    }
  }
  await task.destroy();
  return found;
}

const csv = "team,opened,closed\nPlatform,128,131\nData,74,69\nWeb,203,210\nMobile,96,90\n";
const chart = (kind: "bar" | "pie") =>
  kind === "bar"
    ? { type: "chart", chart: "bar", data: "t", category: "team", series: [{ column: "opened" }] }
    : { type: "chart", chart: "pie", data: "t", category: "team", value: "closed" };

const request = {
  schemaVersion: 1,
  locale: { tag: "en-GB" },
  data: [
    {
      name: "t",
      format: "csv",
      content: csv,
      types: [
        { column: "opened", type: "number" },
        { column: "closed", type: "number" },
      ],
    },
  ],
  report: {
    schemaVersion: 1,
    title: "Sizes",
    sections: [
      {
        blocks: [
          { type: "kpi", label: "Opened", value: 501 },
          { type: "columns", columns: [{ blocks: [chart("bar")] }, { blocks: [chart("bar")] }] },
          { type: "pagebreak" },
          {
            type: "columns",
            columns: [
              { blocks: [chart("pie")] },
              { blocks: [chart("pie")] },
              { blocks: [chart("pie")] },
            ],
          },
        ],
      },
    ],
  },
} as unknown as RenderRequest;

test("the smallest text prints at 7.5 pt: a chart's labels in a column, a KPI's label, the header and the page number", async () => {
  const printed = await sizes(await renderPdf(request, { engine }));
  const sizeOf = (text: string) =>
    printed.filter((item) => item.text === text).map(({ size }) => size.toFixed(1));
  // the chart's categories in half and third columns, and the KPI's label
  for (const text of ["Platform", "Mobile", "Opened"]) {
    assert.ok(
      sizeOf(text).length > 0,
      `${text} not among ${JSON.stringify(printed.map((item) => item.text))}`,
    );
    assert.ok(
      sizeOf(text).every((size) => size === "7.5"),
      `${text}: ${String(sizeOf(text))}`,
    );
  }
  // the header of the second page, beside the title on the first, and the page numbers
  assert.deepEqual(sizeOf("Sizes").sort(), ["20.0", "7.5"]);
  const numbers = printed
    .filter(({ text }) => /^\d\/\d$/.test(text))
    .map(({ size }) => size.toFixed(1));
  assert.deepEqual(numbers, ["7.5", "7.5"]);
  const smallest = Math.min(...printed.map(({ size }) => size));
  assert.ok(smallest > 7.45, `smallest text ${smallest.toFixed(2)} pt`);
});
