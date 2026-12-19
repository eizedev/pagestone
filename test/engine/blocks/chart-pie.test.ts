// A pie block that may mislead warns at the field to change, and its share reaches the labels.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  renderBlock,
  type Block,
  type RenderWarning,
  type Table,
} from "../../../src/engine/index.ts";
import { context, texts } from "./chart-helpers.ts";

suite("a pie that may mislead", () => {
  test("warns at the field to change, and share reaches its labels", () => {
    const at = (block: Block, data: Table) => {
      const warnings: RenderWarning[] = [];
      renderBlock(block, { ...context, data: () => data, warn: (w) => warnings.push(w) });
      return warnings.map((warning) => `${warning.code} ${warning.path ?? ""}`).join();
    };
    const pie: Block = { type: "chart", chart: "pie", data: "d", category: "c", value: "v" };
    const zeros: Table = {
      columns: ["c", "v"],
      rows: [
        ["a", 0],
        ["b", 0],
      ],
    };
    assert.equal(at(pie, zeros), "pie-all-zero /value");
    const counts: Table = {
      columns: ["c", "v"],
      rows: [
        ["a", 4.2],
        ["b", 10],
      ],
    };
    assert.equal(at({ ...pie, number: { style: "percent" } }, counts), "pie-percent-sum /number");
    const html = renderBlock({ ...pie, share: true }, { ...context, data: () => counts });
    assert.ok(texts(html).includes("70.4%"), texts(html).join(" | "));
  });
});
