// A chart block's errors name the block's field and the data row, counted from 1, not the part of
// the chart the engine builds from it (src/engine/blocks/chart-errors.ts). They name no column and
// no value.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { renderBlock, type Table } from "../../../src/engine/index.ts";
import type { ChartBlock } from "../../../src/engine/schema/types.ts";
import { bar, CELLS, context } from "./chart-helpers.ts";

/** A name no message would hold by chance, for a column and a label. */
const MARKER = "Zq7mkR";
const LONG = "x".repeat(201);

/** Expects `block` over `table` to fail with `code` at the block's `path`, with `message`. */
function fails(block: ChartBlock, table: Table, code: string, path: string, message: string) {
  assert.throws(
    () => renderBlock(block, { ...context, data: () => table }),
    (error: Error & { code?: string; path?: string }) => {
      assert.deepEqual([error.code, error.path, error.message], [code, path, message]);
      assert.ok(!error.message.includes(MARKER));
      return true;
    },
  );
}

const SALES: Table = {
  columns: ["quarter", MARKER, "closed"],
  rows: [
    ["Q1", 1, 2],
    ["Q2", 3, 1e16],
  ],
};
const VALUE_RANGE = "must be a number from -1000000000000000 to 1000000000000000.";
const TOO_LONG = "is longer than 200 characters.";

suite("a chart's error names the block's field and the row", () => {
  test("a value of a series", () => {
    const block = bar({ category: "quarter", series: [{ column: MARKER }, { column: "closed" }] });
    fails(block, SALES, "chart-value", "/series/1/column", `Row 2: The value ${VALUE_RANGE}`);
  });

  test("a category", () => {
    const table: Table = {
      columns: ["quarter", "n"],
      rows: [
        ["Q1", 1],
        [LONG, 2],
      ],
    };
    const block = bar({ series: [{ column: "n" }] });
    fails(block, table, "chart-label-too-long", "/category", `Row 2: The category ${TOO_LONG}`);
  });

  test("a series name, from its label or else its column", () => {
    const table: Table = { columns: ["quarter", LONG], rows: [["Q1", 1]] };
    const named = bar({ series: [{ column: LONG, label: `${LONG}${MARKER}` }] });
    fails(named, table, "chart-label-too-long", "/series/0/label", `The series name ${TOO_LONG}`);
    const unnamed = bar({ series: [{ column: LONG }] });
    fails(
      unnamed,
      table,
      "chart-label-too-long",
      "/series/0/column",
      `The series name ${TOO_LONG}`,
    );
  });

  test("a slice's value and label", () => {
    const pie: ChartBlock = { type: "chart", chart: "pie", data: "d", category: "c", value: "v" };
    const big: Table = {
      columns: ["c", "v"],
      rows: [
        ["a", 1],
        ["b", 1e16],
      ],
    };
    fails(pie, big, "chart-value", "/value", `Row 2: The value ${VALUE_RANGE}`);
    const long: Table = { columns: ["c", "v"], rows: [[LONG, 1]] };
    fails(pie, long, "chart-label-too-long", "/category", `Row 1: The category ${TOO_LONG}`);
  });
});

suite("a heatmap's error names the row", () => {
  test("of a category, the first that holds it, and of a cell", () => {
    const heatmap: ChartBlock = {
      type: "chart",
      chart: "heatmap",
      data: "cells",
      x: "day",
      y: "team",
      value: "n",
    };
    const long: Table = { ...CELLS, rows: [...CELLS.rows, ["Wed", LONG, 2], ["Thu", LONG, 4]] };
    fails(heatmap, long, "chart-label-too-long", "/y", `Row 4: The y category ${TOO_LONG}`);
    const big: Table = { ...CELLS, rows: [...CELLS.rows, ["Tue", "Beta", 1e16]] };
    fails(heatmap, big, "chart-value", "/value", `Row 4: The value ${VALUE_RANGE}`);
    const twice: Table = { ...CELLS, rows: [...CELLS.rows, ["Mon", "Alpha", 9]] };
    fails(
      heatmap,
      twice,
      "block-value",
      "/value",
      "Rows 1 and 4 give the same cell of the heatmap.",
    );
  });
});

suite("a missing column", () => {
  test("is named by its field, also when the data set has it in other capitals", () => {
    const block = bar({ series: [{ column: MARKER.toLowerCase() }] });
    const exact = "Names match exactly, case included.";
    fails(
      block,
      { columns: ["quarter", "n"], rows: [] },
      "block-column-missing",
      "/series/0/column",
      `The block names a column the data set does not have. ${exact}`,
    );
    fails(
      block,
      { columns: ["quarter", MARKER], rows: [] },
      "block-column-missing",
      "/series/0/column",
      `The block names a column the data set does not have. The data set has it in other capitals: ${exact.toLowerCase()}`,
    );
  });
});

suite("an axis's error names its field", () => {
  const fine: Table = { columns: ["quarter", "opened"], rows: [["Q1", 1]] };
  const bars: ChartBlock = { ...bar(), series: [{ column: "opened" }] };

  test("the end of a bar chart's value axis that would cut its bars", () => {
    const cut = "min must be 0 or less: bars and areas start at 0.";
    fails({ ...bars, valueAxis: { min: 10 } }, fine, "chart-value", "/valueAxis/min", cut);
  });

  test("an axis title", () => {
    const long = { ...bars, categoryAxis: { title: LONG } };
    const message = `The category axis title ${TOO_LONG}`;
    fails(long, fine, "chart-label-too-long", "/categoryAxis/title", message);
  });
});

suite("a gauge's error names its field", () => {
  const gauge: ChartBlock = { type: "chart", chart: "gauge", data: "d", value: "v" };
  const one: Table = { columns: ["v"], rows: [[1e16]] };

  test("the value, in the one row", () => {
    fails(gauge, one, "chart-value", "/value", `Row 1: The value ${VALUE_RANGE}`);
  });

  test("the end of the scale the block set", () => {
    const fine: Table = { columns: ["v"], rows: [[1]] };
    const max = { ...gauge, max: 0 };
    fails(max, fine, "chart-value", "/max", "max must be greater than min.");
    const both = { ...gauge, min: 5, max: 5 };
    fails(both, fine, "chart-value", "/min", "min must be less than max.");
  });

  test("the title", () => {
    const fine: Table = { columns: ["v"], rows: [[1]] };
    fails({ ...gauge, title: LONG }, fine, "chart-label-too-long", "/title", `title ${TOO_LONG}`);
  });
});
