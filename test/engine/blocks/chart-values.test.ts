// What the chart block prints beside its data: its target in the block's number format, and the
// warning for bars without room for their value. test/engine/charts/ has how both are drawn.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderBlock } from "../../../src/engine/index.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";
import { bar, context, render, texts } from "./chart-helpers.ts";

test("a target prints in the block's number format, sent as a number or as text", () => {
  const number = { style: "percent", digits: 2 } as const;
  for (const value of [99.9, "99.90"]) {
    const shown = texts(render(bar({ number, target: { value, label: "SLA" } })));
    assert.ok(shown.includes("SLA 99.90%"), shown.join(", "));
  }
});

test("bars without room for their value warn at `labels`", () => {
  const warnings: RenderWarning[] = [];
  const block = bar({ labels: true, stacked: true });
  const data = { columns: ["quarter", "opened", "closed"], rows: [["Q1", 980, 2]] };
  renderBlock(block, { ...context, data: () => data, warn: (w) => warnings.push(w) });
  assert.deepEqual(
    warnings.map(({ code, path }) => [code, path]),
    [["chart-values-skipped", "/labels"]],
  );
});
