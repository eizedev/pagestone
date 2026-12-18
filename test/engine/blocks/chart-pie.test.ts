// A pie block that would mislead fails at the field to change, and its share reaches the labels.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { ChartError, renderBlock, type Block, type Table } from "../../../src/engine/index.ts";
import { context, texts } from "./chart-helpers.ts";

suite("a pie that would mislead", () => {
  test("fails at the field to change, and share reaches its labels", () => {
    const at = (block: Block, data: Table) => {
      try {
        renderBlock(block, { ...context, data: () => data });
      } catch (error) {
        assert.ok(error instanceof ChartError && error.code === "chart-value");
        return error.path;
      }
      return assert.fail("the chart rendered");
    };
    const pie: Block = { type: "chart", chart: "pie", data: "d", category: "c", value: "v" };
    const zeros: Table = {
      columns: ["c", "v"],
      rows: [
        ["a", 0],
        ["b", 0],
      ],
    };
    assert.equal(at(pie, zeros), "/value");
    const counts: Table = {
      columns: ["c", "v"],
      rows: [
        ["a", 4.2],
        ["b", 10],
      ],
    };
    assert.equal(at({ ...pie, number: { style: "percent" } }, counts), "/number");
    const html = renderBlock({ ...pie, share: true }, { ...context, data: () => counts });
    assert.ok(texts(html).includes("70.4%"), texts(html).join(" | "));
  });
});
