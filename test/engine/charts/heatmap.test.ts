// The heatmap's scale: values on both sides of 0 apart, in steps the legend names, and a missing
// cell that a reader tells from the lowest value and from the page (#294).
import assert from "node:assert/strict";
import { test } from "node:test";
import { chartDesign, chartTheme } from "../../../src/engine/charts/theme.ts";
import { srgb } from "../../../src/engine/tokens/dtcg.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { labelWidth } from "../../../src/engine/charts/echarts/labels.ts";
import { difference, VISIONS } from "./colour-vision.ts";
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

test("a cell on a round bound takes the step the legend starts there", async () => {
  // steps of 0.1, whose bounds 0.3 and 0.6 are not exact as 3 * 0.1 and 6 * 0.1
  const values = [0, 0.2, 0.3, 0.5, 0.6, 0.7];
  const tenths = { type: "heatmap", x: values.map(String), y: ["row"], values: [values] };
  const fills = elements(await render(tenths))
    .filter(({ attrs }) => attrs.stroke === theme.page && attrs.d?.endsWith("Z"))
    .map(({ attrs }) => attrs.fill);
  assert.notEqual(fills[1], fills[2], "0.2 and 0.3");
  assert.notEqual(fills[3], fills[4], "0.5 and 0.6");
});

test("a legend too wide for one line lists its steps one per line, inside the chart", async () => {
  const width = 200;
  const wide = { type: "heatmap", x: ["a", "b"], y: ["row"], values: [[-1234567.891, 9876543.21]] };
  const steps = elements(await render(wide, { width, height: 220 })).filter(
    ({ tag, text }) => tag === "text" && / – /.test(text),
  );
  assert.ok(steps.length >= 2);
  for (const { attrs, text } of steps) {
    const at = /translate\(([\d.]+)/.exec(attrs.transform ?? "")?.[1] ?? "0";
    const right = Number(at) + Number(attrs.x ?? 0) + labelWidth(text, theme.size.label);
    assert.ok(right <= width, `${text} ends at ${right.toFixed(0)}`);
  }
  assert.equal(new Set(steps.map(({ attrs }) => attrs.transform)).size, steps.length);
});

test("a heatmap without a value shows no scale", async () => {
  const empty = { type: "heatmap", x: ["a"], y: ["row"], values: [[null]] };
  const texts = elements(await render(empty)).map(({ text }) => text);
  assert.ok(!texts.some((t) => / – /.test(t)), texts.join(" | "));
});

test("a design's own color.chart.negative colours the values below 0", async () => {
  // a design's own colour: here the status colour ok, a green far from the default orange
  const negative = tokens.color.status.ok;
  const design = {
    ...tokens,
    color: { ...tokens.color, chart: { ...tokens.color.chart, negative } },
  };
  const fills = elements(await render(crossing, { design }))
    .filter(({ attrs }) => attrs.stroke === theme.page && attrs.d?.endsWith("Z"))
    .map(({ attrs }) => attrs.fill ?? "");
  assert.ok(along(fills[0] ?? "", negative) > 0.5, fills.join(" "));
});

test("color.chart.negative stays far from the accent with each colour vision deficiency", () => {
  // measured with this test's helper (2026-12): about 52 to 67; greyscale print keeps only the
  // order of the legend and the labels, as docs/concepts/charts.md says
  for (const vision of VISIONS.filter((v) => v !== "greyscale")) {
    const d = difference(theme.negative, theme.accent, vision);
    assert.ok(d >= 40, `${vision}: ${d.toFixed(1)}`);
  }
});

/** The fills of the cells with a value, in their order. */
async function fills(chart: unknown, options = {}): Promise<string[]> {
  return elements(await render(chart, options))
    .filter(({ attrs }) => attrs.stroke === theme.page && attrs.d?.endsWith("Z"))
    .map(({ attrs }) => attrs.fill ?? "");
}

test("values that end at 0 cross it too: those below take color.chart.negative", async () => {
  const [below] = await fills({ type: "heatmap", x: ["a", "b"], y: ["row"], values: [[-5, 0]] });
  assert.ok(along(below ?? "", theme.negative) > 0.5, below);
});

test("values all below 0 take color.chart.negative, strongest farthest from 0", async () => {
  const [far, near] = await fills({
    type: "heatmap",
    x: ["a", "b"],
    y: ["row"],
    values: [[-5, -1]],
  });
  const [t1, t2] = [along(far ?? "", theme.negative), along(near ?? "", theme.negative)];
  assert.ok(t1 > 0.5 && t2 < 0.5, `${String(far)} ${String(near)}`);
});

test("on a dark page a missing cell takes that page's colour and strong line", async () => {
  const dark = chartDesign({
    color: {
      surface: { page: { $type: "color", $value: srgb(tokens.color.text.default) } },
      line: { strong: { $type: "color", $value: srgb(tokens.color.line.default) } },
    },
  });
  const look = chartTheme(dark);
  const gaps = elements(await render(crossing, { design: dark })).filter(
    ({ attrs }) => attrs.fill === look.page && attrs.stroke === look.lineStrong,
  );
  assert.equal(gaps.length, 1);
});

test("steps of equal amounts on both sides of 0 look equally strong, also with lopsided values", async () => {
  const [below, above] = await fills({
    type: "heatmap",
    x: ["a", "b", "c"],
    y: ["row"],
    values: [[-0.5, 0.5, 100]],
  });
  const [t1, t2] = [along(below ?? "", theme.negative), along(above ?? "", theme.accent)];
  assert.ok(Math.abs(t1 - t2) < 0.02, `${String(below)} ${String(above)}`);
});

test("the first step starts at the lowest value's bound, also where the division is not exact", async () => {
  // 0.3 / 0.05 is 5.999999999999999, which would add a step 0.25 to 0.3 below the lowest value
  const values = [0.3, 0.5, 0.7];
  const texts = elements(
    await render({ type: "heatmap", x: ["a", "b", "c"], y: ["row"], values: [values] }),
  )
    .map(({ text }) => text)
    .filter((t) => / \u2013 /.test(t));
  assert.ok(
    texts[0]?.startsWith("0.3 \u2013") || texts[0]?.startsWith("0,3 \u2013"),
    texts.join(" | "),
  );
});
