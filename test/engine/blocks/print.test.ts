// Blocks printed in Chromium through the engine: a long table prints in bounded time because it
// is split into chunks. As one table, the same 50,000 rows fail to print at all (table/print.ts
// says what was measured). The document is put together here as a template (#19) will: the token stylesheet,
// the blocks' stylesheet and the fragments.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import {
  blockStylesheet,
  renderBlock,
  resolveLocale,
  type Block,
  type Table,
} from "../../../src/engine/index.ts";
import { testEngine } from "../pdf/trap.ts";

const tokens = readFileSync(
  new URL("../../../src/engine/tokens/generated/default.css", import.meta.url),
  "utf8",
);
const engine = testEngine({});
after(() => engine.close());

function document(blocks: readonly Block[], data: Table): string {
  // a table past the default limits, which bound what one report prints, not what prints at all
  const limits = { tableRows: data.rows.length };
  const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => data, limits };
  const body = blocks.map((block) => renderBlock(block, context)).join("");
  return `<!doctype html><html lang="en"><style>${tokens}${blockStylesheet()}</style>${body}</html>`;
}

const pages = (pdf: Uint8Array) =>
  Buffer.from(pdf)
    .toString("latin1")
    .match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;

test("a table of 50,000 rows prints in chunks, on as many pages as its rows need, in bounded time", async () => {
  const rows = 50_000;
  const data: Table = {
    columns: ["service", "region", "uptime", "checked"],
    rows: Array.from({ length: rows }, (_, i) => [
      `Service ${String(i)}`,
      `Region ${String(i % 7)}`,
      99 + (i % 100) / 100,
      { kind: "date", ms: Date.UTC(2026, 11, 1 + (i % 28)) },
    ]),
  };
  const blocks: Block[] = [
    { type: "heading", text: "Services" },
    { type: "kpi", label: "Uptime", value: 99.95, target: { value: 99.9, label: "Target" } },
    { type: "table", data: "services", total: { label: "Total", columns: ["uptime"] } },
  ];
  const started = performance.now();
  const pdf = await engine.print(document(blocks, data));
  const seconds = (performance.now() - started) / 1000;
  // about 42 rows fit on a page with the system's sans-serif font (1,192 pages of this data on a laptop); the
  // bounds leave room for another font, not for a missing chunk of 1,000 rows on top of that
  assert.ok(pages(pdf) > rows / 50 && pages(pdf) < rows / 35, String(pages(pdf)));
  // measured at about 4 seconds on a laptop and 13 to 20 on a CI runner. Without chunks the table
  // does not print at all, which the page count catches; the time bound catches a table that prints
  // many times slower
  assert.ok(seconds < 60, `${seconds.toFixed(1)} s`);
});

test("a picture and a drawing print as images from their data: addresses", async () => {
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNQTX79//9/AAx6BHE7f23gAAAAAElFTkSuQmCC";
  const drawing =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>';
  const blocks: Block[] = [
    { type: "image", mediaType: "image/png", content: png, alt: "Logo", width: 20 },
    { type: "svg", content: drawing, alt: "Bar", width: 20 },
  ];
  const pdf = Buffer.from(await engine.print(document(blocks, { columns: [], rows: [] })));
  // the PNG becomes an image object of the PDF; the drawing stays vector paths
  assert.match(pdf.toString("latin1"), /\/Subtype\s*\/Image/);
  assert.equal(pages(pdf), 1);
});
