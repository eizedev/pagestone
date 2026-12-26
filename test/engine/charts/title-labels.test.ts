// The title of the value axis and the labels of the values never share a place: the title stands above
// a label that would reach it, and the chart keeps its layout where none does (#732).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { render } from "./fixtures.ts";
import { place } from "./svg-tree.ts";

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

suite("the title of the value axis stands above the labels it would cross", () => {
  const cases: [string, unknown, string][] = [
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
      chart("bar", [
        [1198, 430, 150],
        [90, 20, 30],
      ]),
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
  for (const [name, spec, label] of cases) {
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
    ["where the bars under the title are low", chart("bar", [[430, 150, 1198]])],
    ["beside horizontal bars", chart("bar", [[1198, 430, 350]], LONG, { horizontal: true })],
    ["above stacked bars", chart("bar", [[1198, 430, 350]], LONG, { stacked: true })],
  ];
  for (const [name, spec] of cases) {
    test(name, async () => {
      assert.deepEqual(await layout(spec), await layout({ ...spec, labels: false }));
    });
  }
});
