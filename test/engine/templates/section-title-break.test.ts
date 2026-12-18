// A section's title at the foot of a page, printed through the engine: it moves to the next page
// with the section's first block rather than stand alone (#407). A report is printed with ever more
// lines of text before the section, so the title passes the foot of the first page once.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { renderPdf, type RenderRequest } from "../../../src/engine/index.ts";
import type { Block } from "../../../src/engine/schema/types.ts";
import { linesOf, pagesOf } from "../page-lines.ts";
import { testEngine } from "../pdf/trap.ts";

const engine = testEngine({});
after(() => engine.close());

/** A key figure, which never splits across pages. */
const figure: Block = { type: "kpi", label: "Closed", value: 500 };

/** A report of `lines` lines of text, then a section titled "Tickets" with `first` as its block. */
const request = (lines: number, first: Block): RenderRequest => ({
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    sections: [
      {
        blocks: [
          {
            type: "text",
            format: "markdown",
            content: Array.from({ length: lines }, (_, i) => `Line ${String(i)}`).join("\n\n"),
          },
        ],
      },
      { title: "Tickets", blocks: [first] },
    ],
  },
});

const firstBlocks: Record<string, Block> = {
  "a key figure": figure,
  columns: { type: "columns", columns: [{ blocks: [figure] }, { blocks: [figure] }] },
};

for (const [name, first] of Object.entries(firstBlocks)) {
  test(`a section's title stays with its first block, also when that is ${name}`, async () => {
    const titlePages = new Set<number>();
    for (let lines = 20; lines <= 34; lines++) {
      const pages = pagesOf(await linesOf(await renderPdf(request(lines, first), { engine })), [
        "Tickets",
        "Closed",
      ]);
      assert.equal(pages.get("Tickets"), pages.get("Closed"), `${String(lines)} lines`);
      titlePages.add(pages.get("Tickets") ?? 0);
    }
    // the text moved the title past the foot of the first page
    assert.deepEqual(
      [...titlePages].sort((a, b) => a - b),
      [1, 2],
    );
  });
}
