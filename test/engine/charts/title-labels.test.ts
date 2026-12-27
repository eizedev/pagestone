// The title of the value axis and the labels of the values never share a place: the title stands above
// a label that would reach it, and the chart keeps its layout where none does (#732).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { render } from "./fixtures.ts";
import { place, texts } from "./svg-tree.ts";

const LONG = "Net amount (EUR), without tax";
const chart = (type: string, values: number[][], title = LONG, more: object = {}) => ({
  type,
  categories: ["North", "Cloud", "Print"],
  series: values.map((of, i) => ({ name: `s${String(i)}`, values: of })),
  labels: true,
  valueAxis: { title },
  ...more,
});

/** The size every text here prints at. */
const SIZE = 10;

/** The box `text` prints in: its sides, and its middle up the chart. */
function box(svg: string, text: string) {
  const { anchor, x, y } = place(svg, text);
  const width = textWidth(text, SIZE, "regular");
  const left = anchor === "middle" ? x - width / 2 : x;
  return { left, right: left + width, y };
}

/** Each chart with the label its title runs over. */
const CROSSED: [string, unknown, string][] = [
  ["a first bar just below the highest value", chart("bar", [[1198, 430, 150]]), "1.198"],
  ["a first bar at the highest value", chart("bar", [[1201, 430, 150]]), "1.201"],
  [
    "a first bar just below an end the caller set",
    chart("bar", [[1198, 430, 150]], LONG, { valueAxis: { title: LONG, max: 1199 } }),
    "1.198",
  ],
  ["bars below zero, labelled at the zero line", chart("bar", [[-1198, -430, -150]]), "-1.198"],
  [
    "the first of two bars",
    chart(
      "bar",
      [
        [1198, 430, 150],
        [90, 20, 30],
      ],
      "Net amount",
    ),
    "1.198",
  ],
  [
    "the second of two bars",
    chart(
      "bar",
      [
        [90, 20, 30],
        [1198, 430, 150],
      ],
      "Net amount in euros, without tax",
    ),
    "1.198",
  ],
  ["a point of a line", chart("line", [[1198, 430, 150]]), "1.198"],
  [
    "a later bar the title runs over",
    chart(
      "bar",
      [[430, 1198, 150]],
      `${LONG} and before any discount, for the suppliers of the year`,
    ),
    "1.198",
  ],
];

suite("the title of the value axis stands above the labels it would cross", () => {
  for (const [name, spec, label] of CROSSED) {
    test(name, async () => {
      const svg = await render(spec);
      const title = (spec as { valueAxis: { title: string } }).valueAxis.title;
      const [above, below] = [box(svg, title), box(svg, label)];
      assert.ok(
        below.left < above.right && below.right > above.left,
        "the title is over the label",
      );
      assert.ok(below.y - above.y >= SIZE, `${String(above.y)} over ${String(below.y)}`);
    });
  }
});

suite("the chart keeps its layout", () => {
  /** Where the title, the highest and the lowest label of the value axis stand. */
  const layout = async (spec: ReturnType<typeof chart>) => {
    const svg = await render(spec);
    return [spec.valueAxis.title, "1.000", "0"].map((text) => place(svg, text));
  };
  const cases: [string, ReturnType<typeof chart>][] = [
    ["beside a short title", chart("bar", [[1198, 430, 150]], "EUR")],
    [
      "beside a title that ends before the second of two bars",
      chart(
        "bar",
        [
          [90, 20, 30],
          [1198, 430, 150],
        ],
        "Net amount in euros",
      ),
    ],
    ["where the bars under the title are low", chart("bar", [[430, 150, 1198]])],
    // the longest bar leaves room for its value, which would shorten the plot (bar-labels.test.ts)
    [
      "beside horizontal bars",
      chart("bar", [[1198, 430, 350]], LONG, {
        horizontal: true,
        valueAxis: { title: LONG, max: 2000 },
      }),
    ],
    ["above stacked bars", chart("bar", [[1198, 430, 350]], LONG, { stacked: true })],
  ];
  for (const [name, spec] of cases) {
    test(name, async () => {
      assert.deepEqual(await layout(spec), await layout({ ...spec, labels: false }));
    });
  }
});

test("a line of too many points for labels keeps its layout", async () => {
  const months = Array.from({ length: 70 }, (_, i) => `m${String(i)}`);
  const values = months.map(() => 9);
  const spec = chart("line", [values], LONG, {
    categories: months,
    valueAxis: { title: LONG, max: 9 },
  });
  const size = { width: 1200, height: 300 };
  assert.equal(await render(spec, size), await render({ ...spec, labels: false }, size));
});

test("a low line chart keeps the labels that stand just beside the title", async () => {
  const series = [
    [1198, 600, 600],
    [100, 500, 500],
  ];
  const spec = chart("line", series, "Net amount (EUR)");
  const svg = await render(spec, { width: 480, height: 150 });
  assert.ok(box(svg, "1.198").left >= box(svg, "Net amount (EUR)").right);
});

test("a low line chart prints no labels where the plot under the raised title is too low", async () => {
  const series = [
    [1198, 600, 600],
    [100, 500, 500],
  ];
  const low = await render(chart("line", series), { width: 480, height: 150 });
  assert.ok(!texts(low).includes("1.198"));
  const high = await render(chart("line", series), { width: 480, height: 220 });
  assert.ok(texts(high).includes("1.198"));
});
