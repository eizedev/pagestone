// The chart block: each chart type from columns of a data set, the fields each type takes, and the
// values a column may hold. chart-document.test.ts has the charts of a document.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { renderBlock, type Block, type Cell, type Table } from "../../../src/engine/index.ts";
import type { ChartBlock } from "../../../src/engine/schema/types.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";
import { bar, CELLS, context, QUARTERS, render, texts } from "./chart-helpers.ts";
import { fails } from "./helpers.ts";

suite("charts of categories from columns of a data set", () => {
  test("a bar chart: a category per row, a series per column, its label or its name", () => {
    const html = render(bar({ labels: true }));
    assert.match(html, /^<div class="ps-chart"><svg [^>]*viewBox=/);
    const shown = texts(html);
    for (const text of ["Q1", "Q2", "Q3", "Opened", "closed", "143", "110"]) {
      assert.ok(shown.includes(text), `${text} in ${shown.join(", ")}`);
    }
  });

  test("the title, and each option of a chart type, reach the chart", () => {
    assert.ok(texts(render(bar({ title: "Tickets" }))).includes("Tickets"));
    const line = bar({ chart: "line", series: [{ column: "opened" }] });
    const pie: ChartBlock = {
      type: "chart",
      chart: "pie",
      data: "quarters",
      category: "quarter",
      value: "opened",
    };
    const options: [ChartBlock, Partial<ChartBlock>][] = [
      [line, { area: true }],
      [line, { labels: true }],
      [bar(), { stacked: true }],
      [bar(), { horizontal: true }],
      [pie, { donut: true }],
      [bar(), { valueAxis: { title: "Tickets" } }],
      [line, { valueAxis: { max: 1000 } }],
      [line, { categoryAxis: { title: "Quarter" } }],
      [bar(), { target: { value: 100, label: "Goal" } }],
    ];
    for (const [block, option] of options) {
      assert.notEqual(render({ ...block, ...option }), render(block), JSON.stringify(option));
    }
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

test("a target prints in the block's number format, sent as a number or as text", () => {
  const number = { style: "percent", digits: 2 } as const;
  for (const value of [99.9, "99.90"]) {
    const shown = texts(render(bar({ number, target: { value, label: "SLA" } })));
    assert.ok(shown.includes("SLA 99.90%"), shown.join(", "));
  }
});

suite("the value axis", () => {
  test("a line's value axis spans its values; a bar's and an area's start at zero", () => {
    const months: Table = {
      columns: ["month", "uptime"],
      rows: [
        ["Jul", 99.95],
        ["Aug", 99.71],
        ["Sep", 99.98],
      ],
    };
    const axis = (change: Partial<ChartBlock>) =>
      texts(
        renderBlock(bar({ category: "month", series: [{ column: "uptime" }], ...change }), {
          ...context,
          data: () => months,
        }),
      ).filter((text) => /^\d/.test(text ?? ""));
    const line = axis({ chart: "line" });
    assert.ok(!line.includes("0"), line.join(", "));
    assert.ok(Number(line[0]) >= 99, line.join(", "));
    assert.ok(axis({ chart: "bar" }).includes("0"));
    assert.ok(axis({ chart: "line", area: true }).includes("0"));
    // values all the same have no span to fit: their axis starts at zero
    const flat: Table = {
      columns: ["month", "uptime"],
      rows: [
        ["Jul", 100],
        ["Aug", 100],
      ],
    };
    const ticks = texts(
      renderBlock(bar({ chart: "line", category: "month", series: [{ column: "uptime" }] }), {
        ...context,
        data: () => flat,
      }),
    ).filter((text) => /^\d/.test(text ?? ""));
    assert.ok(ticks.length > 1 && ticks.includes("0"), ticks.join(", "));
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
    const pie: ChartBlock = { ...bar(), chart: "pie", value: "opened", valueAxis: {} };
    delete pie.series;
    fails(() => render(pie), "block-value", "/valueAxis");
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

  test("a value that is no number names its row, and text names the types", () => {
    const message = (cell: Cell) => {
      try {
        renderBlock(bar({ category: "m", series: [{ column: "v" }] }), {
          ...context,
          data: () => ({
            columns: ["m", "v"],
            rows: [
              ["Jan", 10],
              ["Feb", cell],
            ],
          }),
        });
      } catch (error) {
        return (error as Error).message;
      }
      return assert.fail("the chart rendered");
    };
    const types = "Give the column the type number in the data set's types";
    // a CSV column, or JSON numbers written as text, hold text until types says number
    assert.equal(message("10.5"), `Row 2 holds text, not a number. ${types}.`);
    assert.equal(
      message(""),
      `Row 2 holds empty text, not a number. ${types}: an empty cell is then a gap.`,
    );
    assert.equal(message(true), "Row 2 holds true or false, not a number.");
    assert.equal(message({ kind: "date", ms: 0 }), "Row 2 holds a date, not a number.");
    assert.equal(
      message({ kind: "datetime", ms: 0 }),
      "Row 2 holds a date and time, not a number.",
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
});

suite("labels that look the same", () => {
  test("warn at the block's field", () => {
    const long = (n: number) =>
      `${"Customer self-service portal reporting ".repeat(4)}${String(n)}`;
    const table: Table = {
      columns: ["c", "x", "v"],
      rows: [1, 2].map((n) => [long(n), long(n), n]),
    };
    const at = (block: Block, data = table) => {
      const warnings: RenderWarning[] = [];
      renderBlock(block, { ...context, data: () => data, warn: (w) => warnings.push(w) });
      return warnings.map((warning) => `${warning.code} ${warning.path ?? ""}`);
    };
    assert.deepEqual(at(bar({ category: "c", series: [{ column: "v" }] })), [
      "chart-labels-ambiguous /category",
    ]);
    const heatmap: Block = {
      type: "chart",
      chart: "heatmap",
      data: "d",
      x: "x",
      y: "c",
      value: "v",
    };
    assert.deepEqual(at({ ...heatmap, x: "v" }), ["chart-labels-ambiguous /y"]);
    const legend: Table = { columns: [long(1), long(2), "c"], rows: [[1, 2, "a"]] };
    const twoSeries = bar({ category: "c", series: [{ column: long(1) }, { column: long(2) }] });
    assert.deepEqual(at(twoSeries, legend), ["chart-labels-ambiguous /series"]);
  });

  test("warn at the data set of an empty chart, and at the block of a gauge off its scale", () => {
    const at = (block: Block, data: Table) => {
      const warnings: RenderWarning[] = [];
      renderBlock(block, { ...context, data: () => data, warn: (w) => warnings.push(w) });
      return warnings.map((warning) => `${warning.code} ${warning.path ?? ""}`);
    };
    const none: Table = { columns: ["c", "v"], rows: [] };
    assert.deepEqual(at(bar({ category: "c", series: [{ column: "v" }] }), none), [
      "chart-data-empty /data",
    ]);
    const gauge: Block = { type: "chart", chart: "gauge", data: "d", value: "v" };
    assert.deepEqual(at(gauge, { columns: ["v"], rows: [[120]] }), ["gauge-above-max "]);
  });
});

suite("categories and formats", () => {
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
    const halves: Table = { columns: ["c", "v"], rows: [[1.5, 1]] };
    fails(
      () =>
        renderBlock(bar({ category: "c", series: [{ column: "v" }] }), {
          ...context,
          data: () => halves,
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
