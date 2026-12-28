// A block in a column (#283): a chart is drawn at its column's width and never scaled down, so its
// text keeps its size; a chart too tight for its data labels prints none; a block that needs more
// than its column, or a chart that would lose its legend or cut its texts, stacks the columns.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { CHART_SIZE_PT, renderBlock, type BlockContext } from "../../../src/engine/index.ts";
import { columnWidths, DEFAULT_ROOM } from "../../../src/engine/blocks/room.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";
import type { ChartBlock, ContentBlock } from "../../../src/engine/schema/types.ts";
import { bar, context, texts } from "./chart-helpers.ts";

const PX_PER_PT = 4 / 3;

/** The warning columns-stacked at `path`, for `columns` side by side, with what would fit instead. */
const stacked = (path: string, columns: number, instead: string) => ({
  code: "columns-stacked",
  path,
  message: `${String(columns)} columns side by side do not fit this block, so they print one below the other; ${instead}.`,
});

/** The warnings, without the hint that the catalogue of codes gives each code. */
const shapes = (warnings: readonly RenderWarning[]) =>
  warnings.map(({ code, path, message }) => ({ code, path, message }));

/** The blocks in `count` equal columns, each column holding `block`, and the warnings it gave. */
function inColumns(block: ContentBlock, count: number) {
  const warnings: RenderWarning[] = [];
  const columns = Array.from({ length: count }, () => ({ blocks: [block] }));
  const html = renderBlock({ type: "columns", columns }, {
    ...context,
    warn: (warning) => warnings.push(warning),
  } satisfies BlockContext);
  return { html, warnings };
}

/** The widths of the charts' SVGs in points, in order. */
const chartWidths = (html: string) =>
  [...html.matchAll(/<svg width="([\d.]+)"/g)].map(([, px]) => Number(px) / PX_PER_PT);

suite("the room of a block", () => {
  test("is the text width of A4 in the default design, shared out less the gaps", () => {
    assert.equal(DEFAULT_ROOM.width.toFixed(1), "481.9");
    assert.deepEqual(
      columnWidths(DEFAULT_ROOM, [1, 1, 1]).map((width) => width.toFixed(1)),
      ["151.3", "151.3", "151.3"],
    );
    assert.deepEqual(
      columnWidths(DEFAULT_ROOM, [2, 1]).map((width) => width.toFixed(1)),
      ["311.9", "156.0"],
    );
  });
});

suite("a chart in a column", () => {
  test("is drawn at its column's width at 16:9, not at the page's", () => {
    const { html, warnings } = inColumns(bar(), 2);
    assert.deepEqual(warnings, []);
    assert.deepEqual(
      chartWidths(html).map((width) => width.toFixed(1)),
      ["233.9", "233.9"],
    );
    const [, height = ""] = /<svg width="[\d.]+" height="([\d.]+)"/.exec(html) ?? [];
    assert.equal((Number(height) / PX_PER_PT).toFixed(1), ((233.9 * 9) / 16).toFixed(1));
    assert.doesNotMatch(html, /ps-columns-stacked/);
  });

  test("is drawn at the widest a chart may be on a page wider than that", () => {
    const wide = { ...context, room: { ...DEFAULT_ROOM, width: CHART_SIZE_PT.max * 1.5 } };
    const html = renderBlock(bar(), wide);
    assert.deepEqual(chartWidths(html), [CHART_SIZE_PT.max]);
  });
});

suite("a chart too tight for its details", () => {
  test("prints all its data labels where each fits, and none where one would not", () => {
    const labelled = bar({ labels: true });
    const wide = texts(renderBlock(labelled, context));
    assert.ok(
      ["120", "110", "98", "102", "143"].every((value) => wide.includes(value)),
      String(wide),
    );
    // twelve categories of two series in 200 points leave no room for a label of 3 digits
    const many: ChartBlock = { ...labelled, data: "many" };
    const rows = Array.from({ length: 12 }, (_, i) => [`M${String(i)}`, 101 + i, 203 + i, ""]);
    const tight = { ...context, room: { ...DEFAULT_ROOM, width: 200 } };
    const narrow = texts(
      renderBlock(many, {
        ...tight,
        data: () => ({ columns: ["quarter", "opened", "closed", "note"], rows }),
      }),
    );
    assert.ok(!narrow.includes("101") && !narrow.includes("214"), String(narrow));
  });

  test("prints no data labels on lines whose points at one category are less than a line apart", () => {
    // a line a unit above the other: the axis spans a hundred units, a unit is less than a line
    const lines = (closed: number) => {
      const rows = [
        ["Q1", 103, closed, ""],
        ["Q2", 217, closed + 114, ""],
      ];
      const data = () => ({ columns: ["quarter", "opened", "closed", "note"], rows });
      const chart = bar({ chart: "line", labels: true });
      return texts(renderBlock(chart, { ...context, data }));
    };
    assert.ok(!lines(104).includes("217"), "close lines");
    assert.ok(lines(13).includes("217") && lines(13).includes("127"), "lines far apart");
  });
});

suite("a chart that would lose what it needs", () => {
  test("keeps its legend, and its columns stack where the chart and its legend do not fit", () => {
    const names = Array.from({ length: 12 }, (_, i) => `Series number ${String(i)}`);
    const rows = [["Q1", ...names.map((_, i) => i + 1)]];
    const data = () => ({ columns: ["quarter", ...names], rows });
    const many = bar({ series: names.map((column) => ({ column })) });
    const shown = texts(
      renderBlock(many, { ...context, data, room: { ...DEFAULT_ROOM, width: 180 } }),
    );
    assert.ok(shown.includes(names[11] ?? ""), String(shown));
    const warnings: RenderWarning[] = [];
    const columns = [{ blocks: [many] }, { blocks: [many] }];
    renderBlock({ type: "columns", columns }, { ...context, data, warn: (w) => warnings.push(w) });
    assert.deepEqual(shapes(warnings), [
      stacked("/columns/0/blocks/0", 2, "a landscape page would"),
    ]);
  });
});

suite("columns too narrow for a block", () => {
  test("stack, each column at the full width, with the warning columns-stacked at the block", () => {
    const { html, warnings } = inColumns(bar(), 3);
    assert.match(html, /<div class="ps-columns ps-columns-stacked">/);
    assert.doesNotMatch(html, /grid-template-columns/);
    // two bar charts fit a half, and three of them a third of the page turned
    assert.deepEqual(shapes(warnings), [
      stacked("/columns/0/blocks/0", 3, "2 columns would, or a landscape page would"),
    ]);
    assert.deepEqual(
      chartWidths(html).map((width) => width.toFixed(1)),
      ["481.9", "481.9", "481.9"],
    );
  });
});

suite("the narrowest column", () => {
  test("a pie or a gauge fits a third, a table of six columns no half", () => {
    const pie: ChartBlock = {
      type: "chart",
      chart: "pie",
      data: "quarters",
      category: "quarter",
      value: "opened",
    };
    // the pie's names go into its legend, its values onto its slices
    const third = inColumns({ ...pie, share: true }, 3);
    assert.deepEqual(third.warnings, []);
    assert.ok(texts(third.html).includes("Q1"), String(texts(third.html)));
    const gauge: ChartBlock = {
      type: "chart",
      chart: "gauge",
      data: "one",
      value: "uptime",
      min: 99,
      max: 100,
    };
    assert.deepEqual(inColumns(gauge, 3).warnings, []);
    const six = { columns: ["a", "b", "c", "d", "e", "f"], rows: [[1, 2, 3, 4, 5, 6]] };
    const table: ContentBlock = { type: "table", data: "six" };
    const warnings: RenderWarning[] = [];
    renderBlock(
      {
        type: "columns",
        columns: [{ blocks: [{ type: "heading", text: "A" }] }, { blocks: [table] }],
      },
      {
        ...context,
        data: () => six,
        warn: (warning) => warnings.push(warning),
      },
    );
    assert.deepEqual(shapes(warnings), [
      stacked("/columns/1/blocks/0", 2, "a landscape page would"),
    ]);
  });
});

test("a pie with share whose slices are all 0 prints empty in a column, with its warning", () => {
  const rows = [
    ["High", 0],
    ["Low", 0],
  ];
  const warnings: RenderWarning[] = [];
  const pie = { type: "chart", chart: "pie", data: "p", category: "k", value: "v" } as const;
  const columns = [true, false].map((donut) => ({ blocks: [{ ...pie, share: true, donut }] }));
  const html = renderBlock(
    { type: "columns", columns },
    { ...context, data: () => ({ columns: ["k", "v"], rows }), warn: (w) => warnings.push(w) },
  );
  assert.deepEqual(
    warnings.map(({ code }) => code),
    ["pie-all-zero", "pie-all-zero"],
  );
  assert.equal(chartWidths(html).length, 2);
});
