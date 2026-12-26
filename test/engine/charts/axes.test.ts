// What a caller sets on the axes of a line or a bar chart (#290, #291): a title per axis, the ends
// of the value axis, and the break mark of a value axis that does not start at 0.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkChart } from "../../../src/engine/charts/check.ts";
import { CHART_LIMITS, ChartError } from "../../../src/engine/charts/limits.ts";
import { render } from "./fixtures.ts";

const check = (chart: unknown) => checkChart(chart, CHART_LIMITS);
const categories = ["a", "b", "c"];
const line = (values: number[], more: object = {}) => ({
  type: "line",
  categories,
  series: [{ name: "s", values }],
  ...more,
});
const bar = (values: number[], more: object = {}) => ({ ...line(values, more), type: "bar" });

/** The texts of an SVG, in order. */
const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, t]) => t);

/** The zigzags of the break mark. */
const zigzags = (svg: string) => svg.match(/<polyline /g)?.length ?? 0;

/** Where `text` prints: its anchor point and its anchor. */
function place(svg: string, text: string) {
  const found = new RegExp(
    `<text[^>]*text-anchor="(\\w+)"[^>]*?(?:y="(-?[\\d.]+)")?[^>]*translate\\(([\\d.]+) ([\\d.]+)\\)[^>]*>${text}<`,
  ).exec(svg);
  assert.ok(found, `${text} prints`);
  const [, anchor, dy, x, y] = found;
  return { anchor, x: Number(x), y: Number(y) + Number(dy ?? 0) };
}

/** The plot's edges, from its grid lines: the first and last of either direction. */
function plotOf(svg: string) {
  const lines = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)" fill="none"/g)];
  const across = lines
    .filter(([, , y1, , y2]) => y1 === y2)
    .map(([, x1, y, x2]) => [Number(x1), Number(y), Number(x2)]);
  const up = lines
    .filter(([, x1, , x2]) => x1 === x2)
    .map(([, x, y1, , y2]) => [Number(x), Number(y1), Number(y2)]);
  const ys = across.map(([, y]) => y ?? 0);
  const xs = up.map(([x]) => x ?? 0);
  return {
    top: ys.length > 0 ? Math.min(...ys) : Math.min(...up.map(([, y1]) => y1 ?? 0)),
    foot: ys.length > 0 ? Math.max(...ys) : Math.max(...up.map(([, , y2]) => y2 ?? 0)),
    left: xs.length > 0 ? Math.min(...xs) : Math.min(...across.map(([x1]) => x1 ?? 0)),
    right: xs.length > 0 ? Math.max(...xs) : Math.max(...across.map(([, , x2]) => x2 ?? 0)),
  };
}

/** Asserts that checking `chart` fails at `path`. */
function refusedAt(chart: unknown, path: string): void {
  assert.throws(
    () => check(chart),
    (error: unknown) => error instanceof ChartError && error.path === path,
    path,
  );
}

suite("axes a caller sets", () => {
  test("are checked and copied", () => {
    const axes = { valueAxis: { title: "Downtime (min)", max: 500 }, categoryAxis: { title: "S" } };
    assert.deepEqual(check(bar([1, 2, 3], axes)), bar([1, 2, 3], axes));
    const fitted = line([99.5, 100, 99.8], { valueAxis: { min: 99 } });
    assert.deepEqual(check(fitted), fitted);
    refusedAt(line([1, 2, 3], { valueAxis: { min: 5, max: 5 } }), "/valueAxis/min");
    assert.throws(() => check(line([1, 2, 3], { valueAxis: { title: 3 } })), ChartError);
    refusedAt(
      line([1, 2, 3], { categoryAxis: { title: "x".repeat(1000) } }),
      "/categoryAxis/title",
    );
    assert.throws(() => check(line([1, 2, 3], { valueAxis: { color: "red" } })), ChartError);
    assert.throws(() => check({ type: "pie", slices: [], valueAxis: {} }), ChartError);
  });

  test("keep 0 on the axis of bars and areas, whose length shows the value", () => {
    refusedAt(bar([5, 6, 7], { valueAxis: { min: 1 } }), "/valueAxis/min");
    refusedAt(bar([-5, -6, -7], { valueAxis: { max: -1 } }), "/valueAxis/max");
    refusedAt(line([5, 6, 7], { area: true, valueAxis: { min: 1 } }), "/valueAxis/min");
    assert.doesNotThrow(() => check(bar([5, 6, 7], { valueAxis: { min: -10, max: 10 } })));
  });
});

suite("axis titles", () => {
  test("print beside their axes, the value axis's above it", async () => {
    const axes = { valueAxis: { title: "Downtime (min)" }, categoryAxis: { title: "Service" } };
    for (const chart of [bar([1, 2, 3], axes), bar([1, 2, 3], { ...axes, horizontal: true })]) {
      const shown = texts(await render(chart));
      assert.ok(shown.includes("Downtime (min)") && shown.includes("Service"), shown.join(", "));
    }
  });

  test("take their room from the plot, not from the labels", async () => {
    // the y of the highest and the lowest grid line: the plot's top and foot
    const plot = (svg: string) => {
      const ys = [...svg.matchAll(/<path d="M[\d.]+ ([\d.]+)L[\d.]+ \1"/g)].map(([, y]) =>
        Number(y),
      );
      return { top: Math.min(...ys), foot: Math.max(...ys) };
    };
    const plain = await render(line([1, 2, 3]));
    const titled = await render(
      line([1, 2, 3], { valueAxis: { title: "Value" }, categoryAxis: { title: "Category" } }),
    );
    // the labels are the same; only the titles are added
    assert.deepEqual(
      texts(titled).filter((t) => t !== "Value" && t !== "Category"),
      texts(plain),
    );
    assert.ok(plot(titled).top > plot(plain).top, "the value axis title takes a line above");
    assert.ok(plot(titled).foot < plot(plain).foot, "the category axis title takes a line below");
    // an empty title is none, and takes no room
    assert.deepEqual(
      plot(await render(line([1, 2, 3], { valueAxis: { title: "" } }))),
      plot(plain),
    );
  });
});

suite("axis title places", () => {
  const axes = { valueAxis: { title: "Value" }, categoryAxis: { title: "Category" } };

  test("up the chart: above the plot, from the axis on; across: centred below the labels", async () => {
    for (const [chart, up, across] of [
      [line([1, 2, 3], axes), "Value", "Category"],
      [bar([1, 2, 3], { ...axes, horizontal: true }), "Category", "Value"],
    ] as const) {
      const svg = await render(chart);
      const plot = plotOf(svg);
      const above = place(svg, up);
      const below = place(svg, across);
      assert.equal(above.anchor, "start", up);
      assert.ok(
        above.y < plot.top && Math.abs(above.x - plot.left) < 2,
        JSON.stringify({ above, plot }),
      );
      assert.equal(below.anchor, "middle", across);
      assert.ok(below.y > plot.foot, JSON.stringify({ below, plot }));
      assert.ok(
        Math.abs(below.x - (plot.left + plot.right) / 2) < 2,
        JSON.stringify({ below, plot }),
      );
    }
  });
});

suite("the ends of the value axis", () => {
  test("start and end where the caller set them", async () => {
    const shown = texts(
      await render(line([99.5, 99.8, 100], { valueAxis: { min: 99, max: 101 } })),
    );
    assert.equal(shown.at(0), "99,0");
    assert.ok(shown.includes("101,0"), shown.join(", "));
    const bars = texts(await render(bar([1, 2, 3], { valueAxis: { max: 10 } })));
    assert.ok(bars.includes("10") && bars.includes("0"), bars.join(", "));
  });

  test("print as themselves off ECharts' steps, apart from the label beside them", async () => {
    const shown = texts(await render(line([1.5, 10, 4], { valueAxis: { min: 1.5 } })));
    assert.equal(shown.at(0), "1,5");
    const numbers = shown.filter((t) => /^-?\d/.test(t ?? ""));
    assert.equal(new Set(numbers).size, numbers.length, numbers.join(", "));
  });

  test("always print, a step label close to them gives way", async () => {
    const low = texts(await render(line([60, 80, 100], { valueAxis: { min: 49 } })));
    assert.deepEqual(low.slice(0, 2), ["49", "60"], low.join(", "));
    const high = texts(await render(line([60, 80, 100], { valueAxis: { max: 101 } })));
    assert.ok(high.includes("101") && !high.includes("100"), high.join(", "));
  });

  test("set no axis of a chart without values", async () => {
    const empty = { type: "line", categories, series: [{ name: "s", values: [null, null, null] }] };
    const plain = await render(empty);
    for (const valueAxis of [{ min: 5 }, { max: 9 }, { min: 5, max: 9 }]) {
      assert.equal(await render({ ...empty, valueAxis }), plain, JSON.stringify(valueAxis));
    }
  });

  test("give way to a value beyond them: it extends the axis", async () => {
    const shown = texts(await render(line([5, 50, 120], { valueAxis: { min: 10, max: 100 } })));
    const numbers = shown.filter((t) => /^\d/.test(t ?? "")).map(Number);
    assert.ok(Math.min(...numbers) <= 5 && Math.max(...numbers) >= 120, shown.join(", "));
  });
});

suite("the numbers of an axis with one end set", () => {
  test("reaches the outermost grid line where the axis holds 0", async () => {
    for (const [values, valueAxis, end, outermost] of [
      [[930, 970, 1430], { min: 0 }, "0", "1.500"],
      [[930, 970, 1430], { min: -100 }, "-100", "1.500"],
      [[-930, 970, 1430], { max: 1500 }, "1.500", "-1.000"],
      [[-930, -970, -1430], { max: 0 }, "0", "-1.500"],
      [[0.0012, 0.0031, 0.0143], { min: 0 }, "0,000", "0,015"],
      // a value passes the end the caller set, and extends the axis to the next step
      [[930, 970, 2430], { min: 0, max: 1500 }, "0", "2.500"],
      // in floating point, six steps of 0.2 end just above 1.2
      [[1.1, 0.3, 0.2], { min: 0 }, "0,0", "1,2"],
    ] as const) {
      for (const chart of [
        line([...values], { valueAxis }),
        bar([...values], { valueAxis }),
        bar([...values], { valueAxis, horizontal: true }),
      ]) {
        const shown = texts(await render(chart));
        for (const label of [end, outermost])
          assert.ok(shown.includes(label), `${label}: ${shown.join(", ")}`);
      }
    }
  });

  test("keeps that of the set end where long numbers crowd beside horizontal bars", async () => {
    for (const [valueAxis, ends] of [
      [{ min: -2_000_000_000 }, ["-2.000.000.000", "1.500.000.000"]],
      [{ min: -1_139_625_026 }, ["-1.139.625.026", "1.500.000.000"]],
      [{ max: 1_712_345_678 }, ["0", "1.712.345.678"]],
    ] as const) {
      const values = [1_241_956_418, 1_478_277_066, 1_412_276_035];
      const shown = texts(await render(bar(values, { valueAxis, horizontal: true })));
      for (const end of ends) assert.ok(shown.includes(end), `${end}: ${shown.join(", ")}`);
    }
  });
});

suite("the break mark", () => {
  test("stands at the foot of a value axis that does not start at 0, in place of the base line", async () => {
    assert.equal(zigzags(await render(line([99.7, 100, 99.9]))), 2);
    assert.equal(zigzags(await render(line([1, 2, 3], { valueAxis: { min: 0.5 } }))), 2);
    // apart from the lowest label, which ends left of it
    const svg = await render(line([99.7, 100, 99.9]));
    const mark = Number(/<polyline points="([\d.]+)/.exec(svg)?.[1]);
    const label = place(svg, "99,70");
    assert.equal(label.anchor, "end");
    assert.ok(mark - label.x >= 4, `${String(mark)} after ${String(label.x)}`);
  });

  test("reads at print size: two zigzags one above the other, as wide as two labels are high", async () => {
    const svg = await render(line([99.7, 100, 99.9]));
    const marks = [...svg.matchAll(/<polyline points="([^"]+)"/g)].map(([, points]) => {
      const numbers = (points ?? "").split(" ").map(Number);
      return numbers.flatMap((x, k) => (k % 2 === 0 ? [[x, numbers[k + 1]]] : []));
    });
    const size = Number(/font-size:([\d.]+)px[^>]*>99,70</.exec(svg)?.[1]);
    const [upper = [], lower = []] = marks;
    // the same strokes, moved down: they never cross, as zigzags side by side would
    assert.deepEqual(
      lower.map(([x]) => x),
      upper.map(([x]) => x),
    );
    const apart = new Set(upper.map(([, y], i) => ((lower[i]?.[1] ?? 0) - (y ?? 0)).toFixed(3)));
    assert.equal(apart.size, 1);
    assert.ok(Number([...apart][0]) > 0);
    const xs = upper.map(([x]) => x ?? 0);
    assert.ok(Math.max(...xs) - Math.min(...xs) >= 2 * size, `${xs.join(" ")} at ${String(size)}`);
  });

  test("is not there where the axis holds 0", async () => {
    for (const chart of [
      line([1, 2, 3], { valueAxis: { min: 0 } }),
      line([-1, 2, 3]),
      line([99.7, 100, 99.9], { area: true }),
      bar([99.7, 100, 99.9]),
      // fitted, but ECharts rounds its start down to 0, a step below 0.5
      line([0.5, 10, 4]),
    ]) {
      assert.equal(zigzags(await render(chart)), 0, JSON.stringify(chart));
    }
  });
});
