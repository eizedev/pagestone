// The signs a chart prints instead of words: a dash in the middle of a chart with no values, and an
// arrow after a gauge's value outside its scale, whose arc is then full or empty.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { render } from "./fixtures.ts";
import { texts } from "./svg-tree.ts";

const DASH = "\u2013";

suite("a chart with no values", () => {
  test("draws its frame with a dash in the middle", async () => {
    const empty = { categories: [], series: [{ name: "s", values: [] }] };
    for (const chart of [
      { type: "line", ...empty },
      { type: "bar", ...empty },
      { type: "bar", horizontal: true, ...empty },
      { type: "heatmap", x: [], y: [], values: [] },
    ]) {
      assert.deepEqual(texts(await render(chart)), [DASH], chart.type);
    }
  });

  test("of a title keeps it above the dash", async () => {
    const chart = {
      type: "line",
      title: "Uptime",
      categories: [],
      series: [{ name: "s", values: [] }],
    };
    assert.deepEqual(texts(await render(chart)), ["Uptime", DASH]);
  });

  test("is only a chart of no values", async () => {
    const chart = { type: "bar", categories: ["a"], series: [{ name: "s", values: [null] }] };
    assert.ok(!texts(await render(chart)).includes(DASH));
  });
});

suite("a gauge outside its scale", () => {
  const value = async (gauge: object) =>
    texts(await render({ type: "gauge", min: 0, max: 100, ...gauge })).find(
      (text) => /\d/.test(text) && text !== "0" && text !== "100",
    );

  test("marks its value with an arrow up above the scale and down below it", async () => {
    // the fixtures' numbers locale is de-DE
    assert.equal(await value({ value: 120 }), "120 \u25b4");
    assert.equal(await value({ value: -12.5 }), "-12,5 \u25be");
    // on a scale of its own, with a title and a label
    const own = { min: 50, max: 200, title: "Budget", label: "Spent" };
    const shown = async (value: number) => texts(await render({ type: "gauge", ...own, value }));
    assert.deepEqual(await shown(40), ["50", "200", "Spent", "40 \u25be", "Budget"]);
    assert.deepEqual(await shown(60), ["50", "200", "Spent", "60", "Budget"]);
  });

  test("and no arrow on the scale, at its ends too", async () => {
    assert.equal(await value({ value: 99.5 }), "99,5");
    // a value that only rounds to an end prints as that end, without an arrow
    for (const ends of [{ value: 0 }, { value: 100 }, { value: 100.0004 }, { value: -0.0004 }]) {
      const shown = texts(await render({ type: "gauge", ...ends }));
      assert.ok(!shown.some((text) => /[\u25b4\u25be]/.test(text)), shown.join(" | "));
    }
  });
});
