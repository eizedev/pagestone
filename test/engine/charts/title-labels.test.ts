// The title of the value axis and the labels of the values never share a place: the title stands above
// a label that would reach it, and stays where it is above one that would not (#732).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { render } from "./fixtures.ts";
import { place } from "./svg-tree.ts";

const TITLE = "Net amount";
const chart = (type: string, values: number[][], more: object = {}) => ({
  type,
  categories: ["North", "Cloud", "Print"],
  series: values.map((of, i) => ({ name: `s${String(i)}`, values: of })),
  labels: true,
  valueAxis: { title: TITLE },
  ...more,
});

/** How far the middle of the title is above that of `label`, and the size both print at. */
async function above(spec: unknown, label: string, title = TITLE, width = 480) {
  const svg = await render(spec, { width });
  const size = Number(/font-size:([\d.]+)px[^>]*>Net amount/.exec(svg)?.[1]);
  return { up: place(svg, label).y - place(svg, title).y, size };
}

suite("the title of the value axis stands a line above the labels", () => {
  const cases: [string, unknown, string][] = [
    ["a first bar just below the highest value", chart("bar", [[1198, 430, 150]]), "1.198"],
    ["a first bar at the highest value", chart("bar", [[1200, 430, 150]]), "1.200"],
    [
      "a first bar just below an end the caller set",
      {
        ...chart("bar", [[1198, 430, 150]]),
        valueAxis: { title: TITLE, max: 1199 },
      },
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
  ];
  for (const [name, spec, label] of cases) {
    test(name, async () => {
      const { up, size } = await above(spec, label);
      assert.ok(up >= size, `${String(up)} at ${String(size)}`);
    });
  }

  test("a later bar in a narrow chart, where the title runs over it", async () => {
    const title = "Net amount in thousands";
    const spec = chart("bar", [[430, 1198, 150]], { valueAxis: { title } });
    const { up, size } = await above(spec, "1.198", title, 240);
    assert.ok(up >= size, `${String(up)} at ${String(size)}`);
  });
});

suite("the title of the value axis stays in its place", () => {
  const titleAt = async (spec: unknown) => place(await render(spec), TITLE).y;

  test("above labels that do not reach it: the plot keeps its height", async () => {
    const low = chart("bar", [[430, 150, 1198]]);
    const plain = { ...low, labels: false };
    assert.equal(
      await render(low).then((svg) => place(svg, "1.000").y),
      await render(plain).then((svg) => place(svg, "1.000").y),
    );
    assert.equal(await titleAt(low), await titleAt(plain));
  });

  test("beside horizontal bars, and above stacked ones, whose labels stand inside", async () => {
    for (const more of [{ horizontal: true }, { stacked: true }]) {
      const spec = chart("bar", [[1198, 430, 350]], more);
      assert.equal(
        await titleAt(spec),
        await titleAt({ ...spec, labels: false }),
        JSON.stringify(more),
      );
    }
  });
});
