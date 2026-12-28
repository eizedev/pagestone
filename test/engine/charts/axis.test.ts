// A plain line's value axis spans its values only where its labels can be read; elsewhere it starts
// at zero (#263), and every value axis shows the digits its steps need (#282). The values are the
// measurements of the issues, in German numbers (fixtures.ts).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import type { ChartRenderOptions } from "../../../src/engine/charts/echarts/renderer.ts";
import { render } from "./fixtures.ts";

/** The value axis's labels of a line chart of `values`, or of a bar chart of the series, in order. */
async function axis(
  values: (number | null)[],
  valueFormat?: ChartRenderOptions["valueFormat"],
  bars?: { stacked: boolean; series: (number | null)[][] },
): Promise<string[]> {
  const categories = values.map((_, i) => `c${String(i)}`);
  const chart =
    bars === undefined
      ? { type: "line" as const, categories, series: [{ name: "s", values }] }
      : {
          type: "bar" as const,
          categories,
          stacked: bars.stacked,
          series: bars.series.map((v, i) => ({ name: `s${String(i)}`, values: v })),
        };
  const svg = await render(chart, valueFormat === undefined ? {} : { valueFormat });
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
    .map(([, text]) => text ?? "")
    .filter((text) => !/^(c|s)\d+$/.test(text));
}

/** Whether `label` is zero, with any fraction digits. */
const isZero = (label: string) => /^0(,0+)?$/.test(label);

/** Asserts that `labels` are as many as distinct. */
function distinct(labels: string[]): void {
  assert.equal(new Set(labels).size, labels.length, labels.join(", "));
}

suite("a line's value axis", () => {
  test("spans values whose steps its format shows", async () => {
    const labels = await axis([99.7, 100]);
    assert.equal(labels[0], "99,70");
    assert.equal(new Set(labels).size, labels.length, labels.join(", "));
    // more decimals show smaller steps
    const fine = await axis([1, 1.001], { digits: 6 });
    assert.ok(!fine.includes("0,000000"), fine.join(", "));
    assert.equal(new Set(fine).size, fine.length, fine.join(", "));
  });

  test("spans close values at the steps ECharts takes, negative ones and gaps too", async () => {
    // a step of 0.01 shows in two decimals, though a fifth of the span, 0.008, would not
    const close = await axis([99.9, 99.94], { style: "percent", digits: 2 });
    assert.ok(close.includes("99,90&nbsp;%") && close.includes("99,94&nbsp;%"), close.join(", "));
    const crossing = await axis([-1, null, 1]);
    assert.ok(crossing.includes("-1,0") && !crossing.includes("-2,0"), crossing.join(", "));
  });

  test("starts at zero where its format would show the same label at every step", async () => {
    for (const values of [
      [0.3, 0.1 + 0.2],
      [0.9995, 0.9999],
      [1, 1.001],
      [1_000_000, 1_000_000.001],
      // steps too fine to count at that size: no endless count of them
      [1e13, 1e13 + 0.004],
      [999_999_999_999_999.5, 1e15],
      [-1e15, -999_999_999_999_999.5],
    ]) {
      const labels = await axis(values);
      assert.ok(labels.some(isZero), `${values.join(", ")}: ${labels.join(", ")}`);
      assert.equal(
        new Set(labels).size,
        labels.length,
        `${values.join(", ")}: ${labels.join(", ")}`,
      );
    }
  });

  test("starts at zero, with labels, where its values differ by less than ECharts can label", async () => {
    for (const values of [
      [1e-10, 1e-10 + 1e-20],
      [1e-14, 1e-14 + 1e-25],
    ]) {
      const labels = await axis(values);
      // labels from zero: the axis is there to read
      assert.ok(
        labels.length > 1 && isZero(labels[0] ?? ""),
        `${values.join(", ")}: ${labels.join(", ")}`,
      );
    }
  });
});

suite("a line's value axis digits", () => {
  test("show what its steps need, also where it starts at zero", async () => {
    // the default format shows 3 decimals: the steps of 0.0005 need 4
    const small = await axis([0.001, 0.0015, 0.002]);
    assert.ok(small.includes("0,0005") && small.includes("0,0020"), small.join(", "));
    distinct(small);
    // a format of exactly 2 digits shows as many digits on every label, and 2 where they suffice
    const fixed = await axis([0.001, 0.002], { style: "currency", currency: "EUR", digits: 2 });
    assert.ok(fixed.includes("0,0000&nbsp;€") && fixed.includes("0,0005&nbsp;€"), fixed.join(", "));
    distinct(fixed);
    assert.ok((await axis([10, 20], { digits: 2 })).includes("10,00"));
    assert.ok((await axis([10, 20])).every((label) => !label.includes(",")));
  });
});

suite("a value axis's labels", () => {
  test("all show the same fraction digits, 100,00 % beside 99,95 %", async () => {
    for (const labels of [
      await axis([99.72, 99.93, 99.96], { style: "percent" }),
      await axis([0, 0.5, 2.5]),
      await axis([0, 0], undefined, { stacked: false, series: [[0.25, 1]] }),
    ]) {
      const digits = new Set(labels.map((label) => /,(\d+)/.exec(label)?.[1]?.length ?? 0));
      assert.equal(digits.size, 1, labels.join(", "));
    }
  });
});

suite("a bar chart's value axis", () => {
  test("shows the digits the steps of its bars need", async () => {
    distinct(await axis([0, 0], undefined, { stacked: false, series: [[0.001, 0.002]] }));
  });

  test("shows the digits the steps of its stacked sums need", async () => {
    // stacked, the axis spans 0 to 0.003 and steps of 0.0005; each bar alone, 0.0002
    const series = [
      [0.001, 0.0015],
      [0.0015, 0.0015],
    ];
    const stacked = await axis([0, 0], undefined, { stacked: true, series });
    assert.ok(stacked.includes("0,0030") && stacked.includes("0,0005"), stacked.join(", "));
    distinct(stacked);
    const negative = await axis([0, 0], undefined, {
      stacked: true,
      series: [
        [-0.001, -0.0015],
        [-0.0015, -0.0015],
      ],
    });
    assert.ok(negative.includes("-0,0030"), negative.join(", "));
    distinct(negative);
  });
});

/** The grid lines and the base line of the value axis of `svg`, up the chart or across it. */
function lines(svg: string, horizontal: boolean): number {
  const at = horizontal
    ? /<path d="M([\d.]+) [\d.]+L\1 [\d.]+"/g
    : /<path d="M[\d.]+ ([\d.]+)L[\d.]+ \1"/g;
  // the base line and a flat line of values lie on a grid line, half a pixel off it at most
  return new Set([...svg.matchAll(at)].map(([, place]) => Math.floor(Number(place)))).size;
}

/** The value axis's labels of `chart`, once each grid line has its label and none repeats. */
async function numbered(
  chart: { values: number[]; type?: string; [more: string]: unknown },
  valueFormat?: ChartRenderOptions["valueFormat"],
): Promise<string[]> {
  const { values, type = "line", ...more } = chart;
  const series = [
    { name: "s0", values },
    { name: "s1", values },
  ];
  const spec = { type, categories: values.map((_, i) => `c${String(i)}`), series, ...more };
  const svg = await render(spec, valueFormat === undefined ? {} : { valueFormat });
  const labels = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
    .map(([, text]) => text ?? "")
    .filter((text) => !/^(c|s)\d+$/.test(text));
  distinct(labels);
  assert.equal(labels.length, lines(svg, more.horizontal === true), labels.join(", "));
  return labels;
}

suite("the value axis of values that are all the same", () => {
  const zeros = [0, 0, 0];

  test("of 0 reads 0 and 1 in every line and bar chart", async () => {
    for (const more of [
      {},
      { area: true },
      { type: "bar" },
      { type: "bar", stacked: true },
      { type: "bar", horizontal: true },
      { type: "bar", horizontal: true, stacked: true },
    ]) {
      const chart = { values: zeros, ...more };
      assert.deepEqual(await numbered(chart), ["0", "1"]);
      assert.deepEqual(await numbered({ ...chart, valueAxis: { min: 0 } }), ["0", "1"]);
      assert.deepEqual(await numbered({ ...chart, valueAxis: { max: 0 } }), ["-1", "0"]);
    }
  });

  test("of 0 keeps the digits its number format always shows", async () => {
    const chart = { values: zeros, type: "bar" };
    assert.deepEqual(await numbered(chart, { style: "percent" }), ["0&nbsp;%", "1&nbsp;%"]);
    const euros = { style: "currency", currency: "EUR", digits: 2 } as const;
    assert.deepEqual(await numbered(chart, euros), ["0,00&nbsp;€", "1,00&nbsp;€"]);
  });

  test("with an end set at the value runs on from it, each grid line with its number", async () => {
    for (const [value, end, first, last] of [
      [100, "min", "100", "150"],
      [0.001, "min", "0,0010", "0,0015"],
      // the grid line at 100, too close to the end for a number of its own, gives way with it
      [99.93, "min", "99,93", "150,00"],
      [-7, "max", "-10,5", "-7,0"],
      [1e15, "min", "1.000.000.000.000.000", "1.500.000.000.000.000"],
    ] as const) {
      const labels = await numbered({ values: [value, value], valueAxis: { [end]: value } });
      assert.deepEqual([labels[0], labels.at(-1)], [first, last], labels.join(", "));
    }
    // values that differ only by rounding are the same to a reader
    await numbered({ values: [0.3, 0.1 + 0.2], valueAxis: { min: 0.3 } });
  });

  test("with an end set that the value passes includes the value", async () => {
    const labels = await numbered({ values: [40, 40], valueAxis: { min: 50 } });
    assert.equal(labels[0], "40", labels.join(", "));
  });

  test("starts at zero without an end set", async () => {
    assert.deepEqual(await numbered({ values: [100, 100] }), ["0", "20", "40", "60", "80", "100"]);
    assert.equal((await numbered({ values: [0.001, 0.001] })).at(-1), "0,0010");
  });
});
