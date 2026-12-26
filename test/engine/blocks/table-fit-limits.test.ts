// A report whose tables in parts go over a limit (#694): it prints once more, with every table as a
// whole, and the warning names the limit.
import assert from "node:assert/strict";
import { after, suite, test } from "node:test";
import {
  checkRender,
  renderBlock,
  renderPdf,
  resolveLocale,
  type Block,
  type MermaidRenderer,
  type RenderOptions,
  type RenderRequest,
  type RenderWarning,
} from "../../../src/engine/index.ts";
import { DEFAULT_ROOM, type BlockRoom } from "../../../src/engine/blocks/room.ts";
import { ReportTooLargeError, type PrintBudget } from "../../../src/engine/budget.ts";
import { testEngine } from "../pdf/trap.ts";
import { AMOUNT, source, table, text } from "./wide-table-helpers.ts";

const engine = testEngine({});
const locale = resolveLocale({ tag: "en-GB" });
after(() => engine.close());

const break_: Block = { type: "pagebreak" };
const LONG = Array<string>(100).fill("Bluewater");

/** The request of `blocks` over 100 rows of `count` months. */
const reportOf = (blocks: Block[], count: number): RenderRequest => ({
  schemaVersion: 1,
  locale: { tag: "en-GB" },
  data: [
    { name: "d", format: "json", content: source(count, LONG) },
    { name: "zero", format: "json", content: JSON.stringify([{ a: "x", b: 0 }]) },
  ],
  report: { schemaVersion: 1, sections: [{ blocks }] },
});

/** The warnings of a render within `limits`. */
const rendered = async (request: RenderRequest, limits: Partial<RenderOptions>) => {
  let warnings: readonly RenderWarning[] = [];
  const onWarnings = (given: readonly RenderWarning[]) => (warnings = given);
  await renderPdf(request, { engine, mermaid: engine, ...limits, onWarnings });
  return warnings;
};

/** The codes of the warnings of `blocks` within `budget`, from the render and from the check. */
const warned = async (blocks: Block[], budget: Partial<PrintBudget>, count = 8) => {
  const request = reportOf(blocks, count);
  const codes = (given: readonly RenderWarning[]) => given.map(({ code }) => code);
  return {
    codes: codes(await rendered(request, { budget })),
    checked: codes(await checkRender(request, { budget })),
  };
};

suite("a report that prints only without parts", () => {
  test("prints its table as a whole when the parts are over the cells", async () => {
    // 101 rows of 9 columns; in 2 parts, the first column once more
    const whole = { codes: ["table-too-wide"], checked: ["table-too-wide"] };
    assert.deepEqual(await warned([table(8)], { printedCells: 101 * 9 }), whole);
    const split = { codes: ["table-split"], checked: ["table-split"] };
    assert.deepEqual(await warned([table(8)], { printedCells: 101 * 10 }), split);
  });

  test("prints its table as a whole when the parts are over the pages", async () => {
    // each table fills 4 pages as a whole, and 6 in parts
    // a check prints nothing, so it does not know the pages
    const whole = { codes: ["table-too-wide"], checked: ["table-split"] };
    assert.deepEqual(await warned([table(8)], { pages: 5 }), whole);
    assert.deepEqual((await warned([table(8)], { pages: 6 })).codes, ["table-split"]);
    const after = [text, break_, text, break_, table(8)];
    assert.deepEqual((await warned(after, { pages: 7 })).codes, ["table-too-wide"]);
    const beside = {
      type: "columns",
      columns: [{ blocks: [table(4)] }, { blocks: [text] }],
    } as Block;
    assert.deepEqual((await warned([beside], { pages: 5 }, 4)).codes, ["table-too-wide"]);
    await assert.rejects(warned([table(8)], { pages: 2 }), ReportTooLargeError);
  });
});

suite("the second attempt", () => {
  test("names the limit, and gives every other warning once", async () => {
    const pie: Block = { type: "chart", chart: "pie", data: "zero", category: "a", value: "b" };
    const request = reportOf([pie, table(8)], 8);
    const limits: [Partial<RenderOptions>, string][] = [
      [{ budget: { printedCells: 101 * 9 } }, "limits.budget.printedCells"],
      [{ budget: { pages: 5 } }, "limits.budget.pages"],
      [{ blockLimits: { outputBytes: 37_500 } }, "limits.block.outputBytes"],
    ];
    for (const [limit, name] of limits) {
      const [zero, wide, ...more] = await rendered(request, limit);
      assert.equal(zero?.code, "pie-all-zero", name);
      assert.equal(wide?.code, "table-too-wide", name);
      assert.ok(wide.message.endsWith(`the report would be over ${name}.`), wide.message);
      assert.deepEqual(more, []);
    }
  });

  test("renders once more only for a limit the parts count towards", async () => {
    const diagram: Block = { type: "diagram", format: "mermaid", content: "flowchart LR\n  A" };
    const request = reportOf([table(8), text, diagram], 8);
    let drawn = 0;
    const mermaid: MermaidRenderer = {
      renderMermaid: (...given) => {
        drawn += 1;
        return engine.renderMermaid(...given);
      },
    };
    await rendered(request, { mermaid, budget: { printedCells: 101 * 9 } });
    assert.equal(drawn, 2);
    drawn = 0;
    const over = rendered(request, { mermaid, budget: { totalTextBytes: 1 } });
    await assert.rejects(over, ReportTooLargeError);
    assert.equal(drawn, 1);
  });
});

test("a long heading costs a table in parts about what it costs the same table as a whole", () => {
  const columns = [
    "&".repeat(512 * 1024),
    ...Array.from({ length: 199 }, (_, i) => `M${String(i)}`),
  ];
  const data = { columns, rows: [columns.map(() => AMOUNT)] };
  /** The time a render in `room` takes, also one whose parts repeat the heading past a limit. */
  const timed = (room: BlockRoom) => {
    const start = performance.now();
    try {
      renderBlock({ type: "table", data: "d" }, { locale, data: () => data, room });
    } catch (error) {
      assert.match(String(error), /bytes of HTML/);
    }
    return performance.now() - start;
  };
  // measured: 4 times as long, for the parts made before the limit; 70 times when each pair of
  // columns the fit measures made the heading's HTML too
  const whole = timed({ ...DEFAULT_ROOM, guessed: true });
  assert.ok(timed(DEFAULT_ROOM) < 20 * whole);
});
