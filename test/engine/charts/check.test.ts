// checkChart: a chart from JSON is checked field by field and copied, before anything is laid out.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkChart } from "../../../src/engine/charts/check.ts";
import { CHART_LIMITS, CHART_VALUE_MIN, ChartError } from "../../../src/engine/charts/limits.ts";

const check = (chart: unknown) => checkChart(chart, CHART_LIMITS);
const refused = (chart: unknown, code: string) => {
  assert.throws(
    () => check(chart),
    (error: unknown) => error instanceof ChartError && error.code === code,
  );
};
const bar = { type: "bar", categories: ["a", "b"], series: [{ name: "s", values: [1, null] }] };

suite("checkChart", () => {
  test("copies a valid chart, leaving out options that are not set", () => {
    const checked = check(JSON.parse(JSON.stringify(bar)));
    assert.deepEqual(checked, bar);
    assert.notEqual(checked, bar);
    assert.deepEqual(check({ type: "gauge", value: 5 }), {
      type: "gauge",
      value: 5,
      min: 0,
      max: 100,
    });
  });

  test("refuses what is no chart", () => {
    for (const chart of [null, [], "bar", 1, { type: "radar" }, { type: "toString" }, {}]) {
      refused(chart, "chart-shape");
    }
    refused(
      Object.assign(Object.create({ type: "bar" }), { categories: [], series: [] }),
      "chart-shape",
    );
  });

  test("refuses unknown fields, also those only ECharts would read", () => {
    refused({ ...bar, itemStyle: { color: "red" } }, "chart-shape");
    refused(
      { ...bar, series: [{ name: "s", values: [1, 2], label: { formatter: "{b}" } }] },
      "chart-shape",
    );
    refused(
      JSON.parse('{"type":"pie","slices":[{"label":"a","value":1}],"__proto__":{"x":1}}'),
      "chart-shape",
    );
    refused({ type: "gauge", value: 1, formatter: () => "x" }, "chart-shape");
  });
});

suite("checkChart: types and values", () => {
  test("refuses fields of the wrong type", () => {
    refused({ ...bar, categories: "ab" }, "chart-shape");
    refused({ ...bar, categories: [{ kind: "date", ms: 0, extra: 1 }, "b"] }, "chart-shape");
    refused({ ...bar, categories: [{ toString: "a" }, "b"] }, "chart-shape");
    refused({ ...bar, series: [{ name: 1, values: [1, 2] }] }, "chart-shape");
    refused({ ...bar, series: [{ name: "s", values: [1] }] }, "chart-shape");
    refused({ ...bar, series: [] }, "chart-shape");
    refused({ ...bar, stacked: "yes" }, "chart-shape");
    refused({ type: "heatmap", x: ["a"], y: ["b"], values: [] }, "chart-shape");
    refused({ type: "pie", slices: [] }, "chart-shape");
  });

  test("refuses numbers that cannot be drawn", () => {
    refused({ ...bar, series: [{ name: "s", values: [1, "2"] }] }, "chart-value");
    refused({ ...bar, series: [{ name: "s", values: [1, Number.NaN] }] }, "chart-value");
    refused({ type: "pie", slices: [{ label: "a", value: -1 }] }, "chart-value");
    refused({ type: "gauge", value: 1, min: 5, max: 5 }, "chart-value");
    refused({ type: "gauge", value: Infinity }, "chart-value");
    refused({ ...bar, categories: [{ kind: "date", ms: Number.NaN }, "b"] }, "chart-value");
  });

  test("messages name the field, never the label or the value", () => {
    const secret = "customer 4711";
    for (const chart of [
      { ...bar, title: `${secret}${"x".repeat(CHART_LIMITS.labelLength)}` },
      { ...bar, series: [{ name: secret, values: [1, secret] }] },
    ]) {
      assert.throws(
        () => check(chart),
        (error: unknown) => error instanceof Error && !error.message.includes(secret),
      );
    }
    // nor a number from the data
    assert.throws(
      () => check({ ...bar, series: [{ name: "s", values: [1.2345e-300, null] }] }),
      (error: unknown) => error instanceof ChartError && !error.message.includes("1.2345"),
    );
  });
});

suite("checkChart: the scale", () => {
  test("refuses a chart whose largest value is below the smallest it draws, but not 0, itself", () => {
    // ECharts refuses some of them only when NODE_ENV is not production (#261): the check does not
    // rely on it
    const tiny = CHART_VALUE_MIN / 10;
    refused({ ...bar, series: [{ name: "s", values: [1e-300, 2e-300] }] }, "chart-value");
    refused({ ...bar, series: [{ name: "s", values: [-tiny, null] }] }, "chart-value");
    refused({ type: "heatmap", x: ["a"], y: ["b"], values: [[tiny]] }, "chart-value");
    refused({ type: "pie", slices: [{ label: "a", value: tiny }] }, "chart-value");
    refused({ type: "gauge", value: 0, min: -tiny, max: tiny }, "chart-value");
    // the largest value at the smallest size, all values 0, and a gauge whose end reaches it draw
    const drawn = (chart: unknown) => {
      assert.equal(check(chart).type, (chart as { type: string }).type);
    };
    drawn({ ...bar, series: [{ name: "s", values: [tiny, -CHART_VALUE_MIN] }] });
    drawn({ ...bar, series: [{ name: "s", values: [0, null] }] });
    drawn({ type: "gauge", value: tiny, min: 0, max: CHART_VALUE_MIN });
  });

  test("draws a small value beside larger ones, such as the remainder of a sum", () => {
    const chart = { ...bar, series: [{ name: "s", values: [100, 0.1 + 0.2 - 0.3] }] };
    assert.deepEqual(check(chart), chart);
  });
});
