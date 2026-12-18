// A chart block over a data set with no rows: a line, a bar or a heatmap prints its frame with a
// dash in the middle; a pie and a gauge, which have nothing to show without a row, fail.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { renderBlock, type Block, type Table } from "../../../src/engine/index.ts";
import { context, texts } from "./chart-helpers.ts";

const DASH = "\u2013";
const EMPTY: Table = { columns: ["c", "v"], rows: [] };
const draw = (block: Block) => texts(renderBlock(block, { ...context, data: () => EMPTY }));

suite("a chart block over a data set with no rows", () => {
  test("of a line, a bar or a heatmap prints a dash", () => {
    const line: Block = {
      type: "chart",
      chart: "line",
      data: "d",
      category: "c",
      series: [{ column: "v" }],
    };
    assert.deepEqual(draw(line), [DASH]);
    assert.deepEqual(draw({ ...line, chart: "bar" }), [DASH]);
    const heatmap: Block = {
      type: "chart",
      chart: "heatmap",
      data: "d",
      x: "c",
      y: "c",
      value: "v",
    };
    assert.deepEqual(draw(heatmap), [DASH]);
  });

  test("of a pie or a gauge fails", () => {
    const pie: Block = { type: "chart", chart: "pie", data: "d", category: "c", value: "v" };
    assert.throws(() => draw(pie), { code: "chart-shape" });
    assert.throws(() => draw({ type: "chart", chart: "gauge", data: "d", value: "v" }), {
      code: "block-value",
    });
  });
});
