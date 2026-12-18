// The heatmap's scale: values on both sides of 0 apart, in steps the legend names, and a missing
// cell that a reader tells from the lowest value and from the page (#294).
import assert from "node:assert/strict";
import { test } from "node:test";
import { chartTheme } from "../../../src/engine/charts/theme.ts";
import { srgb } from "../../../src/engine/tokens/dtcg.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { render } from "./fixtures.ts";
import { elements } from "./svg-tree.ts";

const theme = chartTheme(tokens);

/** How far `colour` lies from the subtle surface towards `end`, 0 to 1, or NaN when off that line. */
function along(colour: string, end: string): number {
  const [c, from, to] = [colour, theme.subtle, end].map((hex) => srgb(hex).components);
  const change = (i: number) => (to?.[i] ?? 0) - (from?.[i] ?? 0);
  // t from the channel that changes most between the two ends
  const most = [0, 1, 2].reduce((a, b) => (Math.abs(change(b)) > Math.abs(change(a)) ? b : a));
  const t = ((c?.[most] ?? 0) - (from?.[most] ?? 0)) / change(most);
  const on = [0, 1, 2].every((i) => {
    const expected = (from?.[i] ?? 0) + ((to?.[i] ?? 0) - (from?.[i] ?? 0)) * t;
    return Math.abs((c?.[i] ?? 0) - expected) < 3 / 255;
  });
  return on ? t : Number.NaN;
}

/** A heatmap of one row whose values cross 0, with a missing cell at the end. */
const crossing = {
  type: "heatmap",
  x: ["a", "b", "c", "d"],
  y: ["row"],
  values: [[-4, 0, 4, null]],
  labels: true,
};

test("values below 0 take color.chart.negative, those above the accent, equal amounts equally strong", async () => {
  const cells = elements(await render(crossing)).filter(
    ({ attrs }) => attrs.stroke === theme.page && attrs.d?.endsWith("Z"),
  );
  const [below, zero, above] = cells.map(({ attrs }) => attrs.fill ?? "");
  assert.equal(cells.length, 3);
  const [t1, t2] = [along(below ?? "", theme.negative), along(above ?? "", theme.accent)];
  assert.ok(t1 > 0.5 && t2 > 0.5, `${String(below)} ${String(above)}`);
  assert.ok(Math.abs(t1 - t2) < 0.02, "-4 and 4 look equally strong");
  assert.ok(along(zero ?? "", theme.accent) < 0.5, "0 lies next to the subtle surface");
});

test("the legend names each step with its bounds, and 0 is one of them", async () => {
  const texts = elements(await render(crossing))
    .filter(({ tag }) => tag === "text")
    .map(({ text }) => text);
  const steps = texts.filter((t) => / – /.test(t));
  assert.ok(steps.length >= 2, steps.join(" | "));
  assert.ok(steps.some((t) => t.endsWith(" – 0")) && steps.some((t) => t.startsWith("0 – ")));
});

test("a missing cell is outlined in the strong line colour with a dash", async () => {
  const drawn = elements(await render(crossing));
  const gap = drawn.filter(
    ({ attrs }) =>
      attrs.fill === theme.page && attrs.stroke === theme.lineStrong && attrs.d?.endsWith("Z"),
  );
  assert.equal(gap.length, 1);
  const dashes = drawn.filter(({ tag, text }) => tag === "text" && text === "–");
  assert.equal(dashes.length, 1);
  assert.equal(dashes[0]?.attrs.fill, theme.muted);
});
