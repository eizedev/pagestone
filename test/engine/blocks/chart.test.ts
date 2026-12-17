// The chart block: each chart type from columns of a data set, the fields each type takes, the
// values a column may hold, and the design and ids a document gives its charts.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { ChartError } from "../../../src/engine/charts/limits.ts";
import { srgb } from "../../../src/engine/tokens/dtcg.ts";
import { tokens as defaults } from "../../../src/engine/tokens/generated/default.ts";
import {
  describeError,
  renderBlock,
  renderDocument,
  resolveLocale,
  type Block,
  type BlockContext,
  type Table,
} from "../../../src/engine/index.ts";
import type { ChartBlock, Report } from "../../../src/engine/schema/types.ts";
import { fails } from "./helpers.ts";

const QUARTERS: Table = {
  columns: ["quarter", "opened", "closed", "note"],
  rows: [
    ["Q1", 120, 110, "a"],
    ["Q2", 98, 102, "b"],
    ["Q3", 143, null, "c"],
  ],
};
const ONE_ROW: Table = { columns: ["uptime"], rows: [[99.95]] };
const CELLS: Table = {
  columns: ["day", "team", "n"],
  rows: [
    ["Mon", "Alpha", 3],
    ["Tue", "Alpha", 5],
    ["Mon", "Beta", 1],
  ],
};
const DATES: Table = {
  columns: ["month", "value"],
  rows: [
    [{ kind: "date", ms: Date.UTC(2026, 10, 1) }, 4],
    [{ kind: "date", ms: Date.UTC(2026, 11, 1) }, 6],
  ],
};
const SETS = new Map([
  ["quarters", QUARTERS],
  ["one", ONE_ROW],
  ["cells", CELLS],
  ["dates", DATES],
]);
const context: BlockContext = {
  locale: resolveLocale({ tag: "en-GB" }),
  data: (name) => SETS.get(name),
};
const render = (block: Block) => renderBlock(block, context);
const bar = (change: Partial<ChartBlock> = {}): ChartBlock => ({
  type: "chart",
  chart: "bar",
  data: "quarters",
  category: "quarter",
  series: [{ column: "opened", label: "Opened" }, { column: "closed" }],
  ...change,
});

/** The text of the chart's SVG, in order. */
const texts = (html: string) =>
  [...html.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, text]) => text);

suite("charts of categories from columns of a data set", () => {
  test("a bar chart: a category per row, a series per column, its label or its name", () => {
    const html = render(bar({ labels: true }));
    assert.match(html, /^<div class="ps-chart"><svg [^>]*viewBox=/);
    const shown = texts(html);
    for (const text of ["Q1", "Q2", "Q3", "Opened", "closed", "143", "110"]) {
      assert.ok(shown.includes(text), `${text} in ${shown.join(", ")}`);
    }
  });

  test("a line chart with an area", () => {
    const html = render(bar({ chart: "line", area: true, series: [{ column: "opened" }] }));
    assert.ok(texts(html).includes("Q3"));
  });

  test("a pie: a slice per row, a date label in the block's date format", () => {
    const pie: Block = {
      type: "chart",
      chart: "pie",
      data: "dates",
      category: "month",
      value: "value",
      date: { style: "long" },
    };
    const shown = texts(render(pie)).join(" ");
    assert.match(shown, /1 November 2026/);
    assert.match(shown, /1 December 2026/);
  });
});

suite("charts of one value or of cells", () => {
  test("a gauge: the value of the data set's one row, in the block's number format", () => {
    const gauge: Block = {
      type: "chart",
      chart: "gauge",
      data: "one",
      value: "uptime",
      label: "Availability",
      min: 90,
      number: { style: "percent", digits: 2 },
    };
    const shown = texts(render(gauge));
    assert.ok(shown.includes("99.95%"), shown.join(", "));
    assert.ok(shown.includes("Availability"));
    fails(() => render({ ...gauge, data: "quarters", value: "opened" }), "block-value", "/data");
  });

  test("a heatmap: one row per cell, columns and rows in the order they first come", () => {
    const heatmap: ChartBlock = {
      type: "chart",
      chart: "heatmap",
      data: "cells",
      x: "day",
      y: "team",
      value: "n",
      labels: true,
    };
    const shown = texts(render(heatmap));
    for (const text of ["Mon", "Tue", "Alpha", "Beta", "3", "5", "1"]) {
      assert.ok(shown.includes(text), `${text} in ${shown.join(", ")}`);
    }
    const twice: Table = { ...CELLS, rows: [...CELLS.rows, ["Mon", "Alpha", 9]] };
    fails(() => renderBlock(heatmap, { ...context, data: () => twice }), "block-value", "/value");
  });
});

suite("the fields of each chart type", () => {
  test("a field the type needs and lacks fails at that field", () => {
    fails(() => render({ ...bar(), category: "" }), "block-column-missing", "/category");
    fails(
      () =>
        render({ type: "chart", chart: "bar", data: "quarters", series: [{ column: "opened" }] }),
      "block-value",
      "/category",
    );
    fails(() => render({ type: "chart", chart: "gauge", data: "one" }), "block-value", "/value");
    fails(
      () => render({ type: "chart", chart: "heatmap", data: "cells", x: "day", value: "n" }),
      "block-value",
      "/y",
    );
  });

  test("a field of another type fails at that field", () => {
    fails(() => render(bar({ donut: true })), "block-value", "/donut");
    fails(() => render(bar({ area: true })), "block-value", "/area");
    fails(() => render(bar({ value: "opened" })), "block-value", "/value");
  });
});

suite("the values of the columns", () => {
  test("a missing column fails at the field that names it", () => {
    fails(() => render(bar({ category: "nope" })), "block-column-missing", "/category");
    fails(
      () => render(bar({ series: [{ column: "opened" }, { column: "nope" }] })),
      "block-column-missing",
      "/series/1/column",
    );
  });

  test("text in a column of values fails; an empty value is a gap", () => {
    fails(() => render(bar({ series: [{ column: "note" }] })), "block-value", "/series/0/column");
    // Q3's closed is empty: no bar and no label, where a 0 would print one
    const zeros = (table: Table) =>
      texts(renderBlock(bar({ labels: true }), { ...context, data: () => table })).filter(
        (text) => text === "0",
      ).length;
    const zero: Table = { ...QUARTERS, rows: [...QUARTERS.rows.slice(0, 2), ["Q3", 143, 0, "c"]] };
    assert.equal(zeros(QUARTERS) + 1, zeros(zero));
  });

  test("an empty category fails; a number is a category as its digits", () => {
    const gap: Table = { columns: ["c", "v"], rows: [[null, 1]] };
    fails(
      () =>
        renderBlock(bar({ category: "c", series: [{ column: "v" }] }), {
          ...context,
          data: () => gap,
        }),
      "block-value",
      "/category",
    );
    const years: Table = {
      columns: ["year", "v"],
      rows: [
        [2025, 1],
        [2026, 2],
      ],
    };
    const html = renderBlock(bar({ category: "year", series: [{ column: "v" }] }), {
      ...context,
      data: () => years,
    });
    assert.ok(texts(html).includes("2026"));
  });

  test("a format that cannot be used fails at its field before the chart is drawn", () => {
    fails(() => render(bar({ number: { style: "currency" } })), "block-format", "/number");
  });
});

suite("charts in a document", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("each chart has ids of its own, and every chart takes the request's design", async () => {
    // a colour of the default design that is no chart colour
    const OTHER = defaults.color.status.bad;
    const design = {
      schemaVersion: 1 as const,
      tokens: { color: { chart: { "1": { $type: "color" as const, $value: srgb(OTHER) } } } },
    };
    // a line chart clips its lines, so its SVG holds an id
    const line = bar({ chart: "line", series: [{ column: "opened" }] });
    const html = await renderDocument({ report: report([line, line]), tokens: design }, context);
    assert.match(html, /id="chart-1-/);
    assert.match(html, /id="chart-2-/);
    // the line takes the request's first chart colour, not the default's
    const charts = html.slice(html.indexOf('<div class="ps-chart">'));
    assert.match(charts, new RegExp(`stroke="${OTHER}"`));
    assert.doesNotMatch(charts, /#2563eb/i);
  });

  test("a chart over a limit of its own fails with the block's place", async () => {
    const many: Table = {
      columns: ["c", "v"],
      rows: Array.from({ length: 1001 }, (_, i) => [`c${String(i)}`, i]),
    };
    const blocks: Block[] = [
      { type: "heading", text: "x" },
      bar({ category: "c", series: [{ column: "v" }] }),
    ];
    await assert.rejects(
      renderDocument({ report: report(blocks) }, { ...context, data: () => many }),
      (error: unknown) => {
        assert.ok(error instanceof ChartError);
        assert.equal(error.code, "chart-too-many-categories");
        assert.equal(describeError(error)?.path, "/report/sections/0/blocks/1");
        return true;
      },
    );
  });
  test("the engine's own checks fail with the block's place, such as a gauge's scale", async () => {
    const gauge: Block = {
      type: "chart",
      chart: "gauge",
      data: "one",
      value: "uptime",
      min: 100,
      max: 100,
    };
    await assert.rejects(renderDocument({ report: report([gauge]) }, context), {
      code: "chart-value",
      path: "/sections/0/blocks/0",
    });
  });
});

suite("the limits and places of charts in a document", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("a heatmap's grid past the chart's limits fails before it is built", async () => {
    const heatmap = (): Block => ({
      type: "chart",
      chart: "heatmap",
      data: "d",
      x: "x",
      y: "y",
      value: "v",
    });
    // each row its own column and row: the grid would be rows times rows cells
    const diagonal = (rows: number): Table => ({
      columns: ["x", "y", "v"],
      rows: Array.from({ length: rows }, (_, i) => [`x${String(i)}`, `y${String(i)}`, i]),
    });
    const code = async (rows: number) => {
      try {
        await renderDocument(
          { report: report([heatmap()]) },
          { ...context, data: () => diagonal(rows) },
        );
      } catch (error) {
        assert.ok(error instanceof ChartError);
        assert.equal(error.path, "/sections/0/blocks/0");
        return error.code;
      }
      return "drawn";
    };
    assert.equal(await code(100), "drawn");
    assert.equal(await code(101), "chart-too-many-values");
    assert.equal(await code(100_000), "chart-too-many-categories");
  });

  test("a chart in a column has the column's place and an id of its own", async () => {
    const line = bar({ chart: "line", series: [{ column: "opened" }] });
    const columns: Block = { type: "columns", columns: [{ blocks: [line] }, { blocks: [line] }] };
    const html = await renderDocument({ report: report([line, columns]) }, context);
    assert.match(html, /id="chart-3-/);
    const pie: Block = { type: "chart", chart: "pie", data: "empty", category: "c", value: "v" };
    const empty: Table = { columns: ["c", "v"], rows: [] };
    const inColumn: Block = { type: "columns", columns: [{ blocks: [pie] }] };
    await assert.rejects(
      renderDocument({ report: report([inColumn]) }, { ...context, data: () => empty }),
      { code: "chart-shape", path: "/sections/0/blocks/0/columns/0/blocks/0" },
    );
  });
});
