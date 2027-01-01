// Which values of a bar chart print (`labels`): every one with room, and a warning with the number
// of the others (#797). Lines keep their rule: where one value has no room, none prints.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import type { RenderWarning } from "../../../src/engine/warnings.ts";
import { render } from "./fixtures.ts";
import { texts } from "./svg-tree.ts";

const NUMBER = { style: "decimal", digits: 1 } as const;
const chart = (type: "line" | "bar", values: (number | null)[][], more: object = {}) => ({
  type,
  labels: true,
  categories: ["Alpha", "Beta", "Gamma"],
  series: values.map((of, i) => ({ name: `s${String(i)}`, values: of })),
  ...more,
});

/** The values a chart prints, of those asked for, and its warnings. */
async function printed(spec: object, values: string[], options: object = {}) {
  const warnings: RenderWarning[] = [];
  const warn = (warning: RenderWarning) => warnings.push(warning);
  const shown = texts(await render(spec, { valueFormat: NUMBER, ...options, warn }));
  return {
    values: values.filter((value) => shown.includes(value)),
    warnings: warnings.map(({ code, path, message }) => [code, path, message]),
  };
}

const missing = (count: number, of: number) => [
  [
    "chart-values-skipped",
    "/labels",
    `The bars have no room for ${String(count)} of ${String(of)} values, which are left out.`,
  ],
];

suite("a value without room in a stacked bar is left out alone, with a warning", () => {
  const parts = [
    [98.3, 95.2, 60.4],
    [1.7, null, 39.6],
  ];
  const fit = ["98,3", "95,2", "60,4", "39,6"];

  test("upright and horizontal", async () => {
    for (const horizontal of [false, true]) {
      const spec = chart("bar", parts, { stacked: true, horizontal });
      assert.deepEqual(await printed(spec, [...fit, "1,7"]), {
        values: fit,
        warnings: missing(1, 5),
      });
    }
  });

  test("and one that just fits its part of a horizontal bar prints", async () => {
    const more = { stacked: true, horizontal: true, categories: ["A"] };
    const spec = (small: number) => chart("bar", [[100 - small], [small]], more);
    assert.deepEqual(await printed(spec(3), ["97,0", "3,0"]), {
      values: ["97,0", "3,0"],
      warnings: [],
    });
    assert.deepEqual(await printed(spec(2), ["98,0", "2,0"]), {
      values: ["98,0"],
      warnings: missing(1, 2),
    });
  });
});

suite("a value too wide for bars side by side is left out alone", () => {
  test("above bars side by side, where it is wider than its bar's share", async () => {
    const spec = chart("bar", [
      [12, 88_888_888_888, 14],
      [21, 22, 23],
    ]);
    const others = ["12,0", "14,0", "21,0", "22,0", "23,0"];
    assert.deepEqual(await printed(spec, [...others, "88.888.888.888,0"], { width: 300 }), {
      values: others,
      warnings: missing(1, 6),
    });
  });

  test("beside horizontal bars, where it would leave the plot no quarter of the chart", async () => {
    const spec = chart("bar", [[11_999_998.5, 1, 2]], { horizontal: true });
    assert.deepEqual(await printed(spec, ["11.999.998,5", "1,0", "2,0"], { width: 90 }), {
      values: ["1,0", "2,0"],
      warnings: missing(1, 3),
    });
  });

  test("and the title of the value axis keeps its place where no value reaches it", async () => {
    // the first value has no room, so nothing stands where the title prints
    const values = [[88_888_888_888, 1, 1]];
    const spec = { ...chart("bar", values), valueAxis: { title: "Amount" } };
    const withLabels = await render(spec, { valueFormat: NUMBER, width: 200 });
    const without = await render({ ...spec, labels: false }, { valueFormat: NUMBER, width: 200 });
    const title = (svg: string) => /transform="[^"]*"[^>]*>Amount</.exec(svg)?.[0];
    assert.ok(title(without));
    assert.equal(title(withLabels), title(without));
  });
});

suite("no warning about values", () => {
  test("where every value has room", async () => {
    const values = [[12, 30, null]];
    for (const more of [{}, { horizontal: true }, { stacked: true }]) {
      const { values: shown, warnings } = await printed(chart("bar", values, more), [
        "12,0",
        "30,0",
      ]);
      assert.deepEqual([shown, warnings], [["12,0", "30,0"], []]);
    }
  });

  test("where the chart prints none, as nobody asked for them", async () => {
    const spec = { ...chart("bar", [[98, 1, 2]], { stacked: true }), labels: false };
    assert.deepEqual(await printed(spec, ["98,0"]), { values: [], warnings: [] });
  });

  test("of a line, which prints all of them or none", async () => {
    // no step of the axis reads like one of them
    const all = ["12,3", "45,2", "15,6"];
    assert.deepEqual(await printed(chart("line", [[12.3, 45.2, 15.6]]), all), {
      values: all,
      warnings: [],
    });
    const close = chart("line", [
      [12.3, 45.2, 15.6],
      [12.4, 20, 33],
    ]);
    assert.deepEqual(await printed(close, all), { values: [], warnings: [] });
  });
});
