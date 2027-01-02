// The target of a line or a bar chart (#798): one thin dashed line that no series looks like, at its
// value on the axis, which always reaches it, with its name and value beside the plot.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkChart } from "../../../src/engine/charts/check.ts";
import { CHART_LIMITS, ChartError } from "../../../src/engine/charts/limits.ts";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import { render } from "./fixtures.ts";
import { elements, place, texts } from "./svg-tree.ts";

const PERCENT = { style: "percent", digits: 2 } as const;
/** The width of the test chart in CSS pixels: 480 points. */
const WIDTH = 640;

const chart = (type: "line" | "bar", values: (number | null)[][], more: object = {}) => ({
  type,
  categories: ["a", "b", "c"],
  series: values.map((of, i) => ({ name: `s${String(i)}`, values: of })),
  ...more,
});
const goal = (value: number, label = "SLA") => ({ target: { value, label } });

interface Line {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** The dashed lines in the text colour: the target, and nothing else a chart draws. */
function targets(svg: string): Line[] {
  return elements(svg)
    .filter(
      ({ attrs }) =>
        attrs["stroke"] === tokens.color.text.default && attrs["stroke-dasharray"] !== undefined,
    )
    .map(({ attrs }) => {
      const [x1 = NaN, y1 = NaN, x2 = NaN, y2 = NaN] =
        attrs["d"]?.match(/-?[\d.]+/g)?.map(Number) ?? [];
      return { x1, y1, x2, y2 };
    });
}

/** The one target line of a chart. */
function targetOf(svg: string): Line {
  const [line, ...more] = targets(svg);
  assert.ok(line, "the target is drawn");
  assert.deepEqual(more, []);
  return line;
}

/** The text that stands at a place of its own in the SVG, as the target's label does. */
const labels = (svg: string) =>
  elements(svg)
    .filter(({ tag, attrs }) => tag === "text" && attrs["x"] !== undefined)
    .map(({ text, attrs }) => ({ text, x: Number(attrs["x"]), y: Number(attrs["y"]) }));

/** Where `value` lies on an axis, from the places of two of its labels. */
function between(svg: string, [a, b]: [string, string], value: number, axis: "x" | "y"): number {
  const [from, to] = [place(svg, a)[axis], place(svg, b)[axis]];
  return from + ((value - Number(a)) / (Number(b) - Number(a))) * (to - from);
}

suite("the target line", () => {
  test("is one thin dashed line in the text colour, without a marker or a legend entry", async () => {
    const svg = await render(chart("line", [[99.93, 99.72, 99.96]], goal(99.9)), {
      valueFormat: PERCENT,
    });
    const { y1, y2 } = targetOf(svg);
    assert.equal(y1, y2);
    // one printed text, the label at the end: a legend would print the name alone
    assert.deepEqual(
      texts(svg).filter((text) => text.includes("SLA")),
      ["SLA 99,90\u00a0%"],
    );
    // the three points of the series are the only marks
    assert.equal(svg.match(/transform="matrix/g)?.length, 3);
  });

  test("prints its value in the report's locale", async () => {
    const locale = resolveLocale({ tag: "en-US" });
    const svg = await render(chart("line", [[99.93, 99.72, 99.96]], goal(99.9)), {
      valueFormat: PERCENT,
      locale,
    });
    assert.ok(texts(svg).includes("SLA 99.90%"));
  });

  test("looks like no series, also where the colours start again", async () => {
    const series = Array.from({ length: 24 }, (_, i) => [i, i + 2, i + 1]);
    const svg = await render(chart("line", series, goal(12)));
    targetOf(svg);
    const look = ({ attrs }: ReturnType<typeof elements>[number]) => ({
      width: Number(attrs["stroke-width"]),
      dash: attrs["stroke-dasharray"],
    });
    const lines = elements(svg).filter(({ attrs }) => attrs["stroke-linejoin"] === "bevel");
    assert.ok(lines.length >= 24);
    const target = elements(svg).find(
      ({ attrs }) => attrs["stroke"] === tokens.color.text.default && attrs["stroke-dasharray"],
    );
    assert.ok(target);
    for (const line of lines) {
      assert.ok(look(line).width > look(target).width);
      assert.notEqual(look(line).dash, look(target).dash);
    }
  });
});

suite("the place of the target line", () => {
  test("lies at its value on upright, horizontal and stacked bars", async () => {
    const values = [
      [12, 30, 45],
      [20, 15, 38],
    ];
    for (const [more, labelled] of [
      [{}, ["0", "40"]],
      [{ stacked: true }, ["0", "80"]],
      [{ horizontal: true }, ["0", "40"]],
      [{ horizontal: true, stacked: true }, ["0", "80"]],
    ] as [object, [string, string]][]) {
      const svg = await render(chart("bar", values, { ...goal(35), ...more }));
      const { x1, x2, y1, y2 } = targetOf(svg);
      const axis = "horizontal" in more ? "x" : "y";
      assert.equal(axis === "x" ? x1 : y1, axis === "x" ? x2 : y2);
      const at = between(svg, labelled, 35, axis);
      assert.ok(Math.abs((axis === "x" ? x1 : y1) - at) < 1, JSON.stringify(more));
    }
  });

  test("is not drawn in a chart without values, which has no axis", async () => {
    for (const values of [[[null, null, null]], [[]]]) {
      const empty = values[0]?.length === 0 ? { categories: [] } : {};
      const svg = await render(chart("bar", values, { ...goal(5), ...empty }));
      assert.deepEqual(targets(svg), []);
    }
  });
});

suite("the value axis of a chart with a target", () => {
  test("reaches a target above or below the values, and past the ends the caller set", async () => {
    const spans: [object, number][] = [
      [chart("line", [[50, 60, 55]], goal(80)), 80],
      [chart("line", [[50, 60, 55]], goal(20)), 20],
      [chart("bar", [[5, 6, 7]], goal(-10)), -10],
      [chart("bar", [[5, 6, 7]], { ...goal(20), horizontal: true }), 20],
      [chart("line", [[50, 60, 55]], { ...goal(20), valueAxis: { min: 40, max: 70 } }), 20],
      [chart("bar", [[5, 6, 7]], { ...goal(20), valueAxis: { max: 10 } }), 20],
    ];
    for (const [spec, value] of spans) {
      const svg = await render(spec);
      targetOf(svg);
      // the axis' own labels: the lowest and the highest one span the target
      const ends = elements(svg)
        .filter(({ tag, text, attrs }) => tag === "text" && attrs["x"] === undefined && text !== "")
        .map(({ text }) => Number(text))
        .filter((value) => !Number.isNaN(value));
      assert.ok(Math.min(...ends) <= value && Math.max(...ends) >= value, texts(svg).join(" | "));
    }
  });
});

const LONG = "Agreed availability of every service in the customer portal";

suite("the label of a target", () => {
  test("stands right of the plot, where no line, bar or value reaches it", async () => {
    for (const type of ["line", "bar"] as const) {
      const values = [
        [99, 100, 98],
        [97, 99, 99],
      ];
      const svg = await render(chart(type, values, { ...goal(99), labels: true }));
      const { x2 } = targetOf(svg);
      const [label] = labels(svg);
      assert.ok(label && label.text === "SLA 99");
      assert.ok(label.x > x2);
      assert.ok(label.x + textWidth(label.text, 10, "regular") <= WIDTH + 0.01);
      // the values end at the plot
      for (const { tag, text, attrs } of elements(svg)) {
        if (tag !== "text" || attrs["text-anchor"] !== "middle") continue;
        assert.ok(place(svg, text).x + textWidth(text, 10, "regular") / 2 < label.x, text);
      }
    }
  });

  test("stands above horizontal bars, under the title of their axis, and within the chart", async () => {
    const more = { horizontal: true, labels: true, categoryAxis: { title: "Service" } };
    for (const value of [0, 25, 50]) {
      const svg = await render(chart("bar", [[12, 30, 45]], { ...goal(value, LONG), ...more }));
      const { y1 } = targetOf(svg);
      const [label] = labels(svg);
      assert.ok(label);
      assert.ok(label.y < y1);
      assert.ok(place(svg, "Service").y < label.y - 5);
      const half = textWidth(label.text, 10, "regular") / 2;
      assert.ok(label.x - half >= -0.01 && label.x + half <= WIDTH + 0.01);
    }
  });
});

suite("a long label of a target", () => {
  test("is shortened in its name and keeps the number whole", async () => {
    const amount = { style: "currency", currency: "EUR", digits: 2 } as const;
    for (const width of [480, 200]) {
      const spec = chart("line", [[1_234_567.5, 2_000_000, 900_000]], goal(1_234_567.89, LONG));
      const svg = await render(spec, { width, valueFormat: amount });
      const [name, number, ...more] = labels(svg);
      assert.match(name?.text ?? "", /^Agreed.*…$|^Agre.*…$/);
      assert.equal(number?.text, "1.234.567,89\u00a0€");
      assert.deepEqual(more, []);
    }
  });

  test("prints a name with braces or markup as it is", async () => {
    const svg = await render(chart("line", [[1, 2, 3]], goal(2, "{a|b} <i>")));
    assert.equal(labels(svg)[0]?.text, "{a|b} <i> 2");
  });
});

suite("the values of a chart with a target", () => {
  test("keep an edge in the colour they stand on, so the line does not strike them out", async () => {
    const edges = async (spec: object) =>
      elements(await render(spec))
        .filter(({ attrs }) => attrs["paint-order"] === "stroke")
        .map(({ attrs }) => attrs["stroke"]);
    const more = { labels: true };
    const page = tokens.color.surface.page;
    assert.deepEqual(await edges(chart("bar", [[40, 50, 60]], { ...more, ...goal(41) })), [
      ...[page, page, page],
    ]);
    const fill = tokens.color.chart["1"];
    const stacked = { ...more, ...goal(41), stacked: true };
    assert.deepEqual(await edges(chart("bar", [[40, 50, 60]], stacked)), [fill, fill, fill]);
    // without a target, a value prints as before
    assert.deepEqual(await edges(chart("bar", [[40, 50, 60]], more)), []);
  });
});

suite("a target from a caller", () => {
  const refusedAt = (target: unknown, path: string, code: string) => {
    assert.throws(
      () => checkChart(chart("line", [[1, 2, 3]], { target }), CHART_LIMITS),
      (error) => error instanceof ChartError && error.path === path && error.code === code,
    );
  };

  test("is a number in the range of a chart and a label within its limit", () => {
    refusedAt({ value: Infinity, label: "T" }, "/target/value", "chart-value");
    refusedAt({ value: 1e16, label: "T" }, "/target/value", "chart-value");
    refusedAt({ value: "5", label: "T" }, "/target/value", "chart-value");
    refusedAt({ value: 5, label: "x".repeat(201) }, "/target/label", "chart-label-too-long");
    refusedAt({ value: 5 }, "", "chart-shape");
    refusedAt({ value: 5, label: "T", colour: "red" }, "", "chart-shape");
  });
});
