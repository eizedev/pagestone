// Values and options at the edges: every refusal is a ChartError with a code, also where ECharts
// itself cannot lay a chart out.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { Worker } from "node:worker_threads";
import { endLabels } from "../../../src/engine/charts/echarts/axes.ts";
import { CHART_DATE_MAX_MS, CHART_VALUE_MAX } from "../../../src/engine/charts/limits.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { charts, render } from "./fixtures.ts";
import { elements, type SvgElement } from "./svg-tree.ts";

const bar = (values: number[], categories: unknown[] = ["a", "b"]) => ({
  type: "bar",
  categories,
  series: [{ name: "s", values }],
});

suite("extreme values", () => {
  test("refuses values and dates beyond their range, as a chart-value error", async () => {
    const cases = [
      bar([1.7e308, -1.7e308]),
      bar([CHART_VALUE_MAX * 10, 1]),
      { type: "heatmap", x: ["a", "b"], y: ["c"], values: [[1.7e308, -1.7e308]] },
      { type: "gauge", value: 0, min: -1e308, max: 1e308 },
      bar([1, 2], [{ kind: "date", ms: CHART_DATE_MAX_MS + 1 }, "b"]),
      { type: "line", categories: ["a", "b"], series: [{ name: "s", values: [1e-300, 2e-300] }] },
    ];
    for (const chart of cases) {
      await assert.rejects(render(chart), { name: "ChartError", code: "chart-value" });
    }
  });

  test("draws the largest values it takes", async () => {
    const svg = await render(bar([CHART_VALUE_MAX, -CHART_VALUE_MAX]));
    assert.ok(elements(svg).length > 5);
  });

  test("refuses holes in a list", async () => {
    const categories: unknown[] = ["a"];
    categories.length = 2;
    await assert.rejects(render(bar([1, 2], categories)), { code: "chart-shape" });
  });
});

suite("input that only JavaScript can send", () => {
  test("refuses a huge list before it is copied", async () => {
    await assert.rejects(render(bar([1, 2], new Array<unknown>(100_000_000))), {
      code: "chart-too-many-categories",
    });
  });

  test("turns an error thrown while the chart is read into chart-shape, without its message", async () => {
    const chart = {
      type: "bar",
      get categories(): never {
        throw new Error("secret label");
      },
    };
    await assert.rejects(render(chart), (error: unknown) => {
      return (
        error instanceof Error && error.name === "ChartError" && !error.message.includes("secret")
      );
    });
  });

  test("refuses a design that lacks a token or has one of another type", async () => {
    const [chart] = charts();
    const withoutSurface = Object.fromEntries(
      Object.entries(tokens.color).filter(([group]) => group !== "surface"),
    );
    const designs = [
      { ...tokens, color: withoutSurface },
      { ...tokens, color: { ...tokens.color, chart: { "1": [tokens.color.accent] } } },
      { ...tokens, font: { ...tokens.font, family: { body: 5 } } },
    ];
    for (const design of designs) {
      await assert.rejects(render(chart, { design: design as never }), { code: "chart-design" });
    }
  });
});

/** The elements of each chart, or an error once they take longer than any chart does. */
async function drawnInTime(charts: unknown[]): Promise<SvgElement[][]> {
  const worker = new Worker(new URL("render-worker.ts", import.meta.url), { workerData: charts });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise((resolve, reject) => {
      worker.once("message", resolve).once("error", reject);
      timer = setTimeout(() => {
        reject(new Error("the charts did not render in 20 s"));
      }, 20_000);
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

// counted in the steps of the axis, these are past the integers a number holds exactly
const [high, low] = [CHART_VALUE_MAX, CHART_VALUE_MAX - 0.1];
const sum = 0.1 + 0.2;

suite("a line whose values differ by almost nothing", () => {
  const line = (values: number[], valueAxis: object) => ({
    ...bar(values),
    type: "line",
    valueAxis,
  });
  test("draw a line, with an end of the axis set", async () => {
    const lines = [
      line([high, high], { min: low }),
      line([-high, -high], { max: -low }),
      line([low, low], { min: low - 0.2, max: high }),
      line([0.3, sum], { min: 0.3 }),
      line([0.3, 0.3], { min: 0.3, max: sum }),
    ];
    for (const drawn of await drawnInTime(lines)) assert.ok(drawn.length > 5);
  });

  test("number no step of the axis twice", () => {
    // steps finer than a number holds here
    const labels = endLabels({ min: 0.3 }, 0.3, 0.3000000000000001, 2e-17);
    assert.deepEqual(labels, [...new Set(labels)]);
  });
});

suite("a heatmap whose values differ by almost nothing", () => {
  const heatmap = (...values: number[]) => ({
    type: "heatmap",
    x: ["a", "b"],
    y: ["c"],
    values: [values],
  });

  /** The fills of the cells and of the legend's swatches, in order, and the legend's texts. */
  const heatmaps = async (maps: unknown[]) =>
    (await drawnInTime(maps)).map((drawn) => ({
      fills: drawn.flatMap(({ tag, attrs }) =>
        tag === "path" && attrs.fill?.startsWith("#") ? [attrs.fill] : [],
      ),
      legend: drawn.filter(({ text }) => text.includes(" \u2013 ")).map(({ text }) => text),
    }));

  test("draw a heatmap as equal values do", async () => {
    const [equal, rounded] = await heatmaps([heatmap(0.3, 0.3), heatmap(0.3, sum)]);
    assert.deepEqual(rounded, equal);
  });

  test("draw a heatmap that colours each cell with a value", async () => {
    const maps = [
      heatmap(high, low),
      heatmap(-high, -low),
      heatmap(-sum, -0.3),
      // just past rounding, where a step is hardly wider than the numbers are apart
      heatmap(4.547471235127883e-13, 4.547471235127887e-13),
      // the first and the last bound, once rounded, lie inside the values
      heatmap(CHART_VALUE_MAX - 1, CHART_VALUE_MAX - 0.5),
      heatmap(0, sum),
    ];
    // ECharts paints a cell outside every step, and the legend's ground, with no opacity
    const clear = (await drawnInTime([heatmap(1, 2), ...maps])).map(
      (drawn) => drawn.filter(({ attrs }) => attrs["fill-opacity"] === "0").length,
    );
    assert.deepEqual(
      clear,
      clear.map(() => clear[0]),
    );
  });

  test("keep whole numbers apart, however large", async () => {
    const [drawn] = await heatmaps([heatmap(CHART_VALUE_MAX - 1000, CHART_VALUE_MAX)]);
    // two cells, and a swatch for each step
    assert.equal(new Set(drawn?.fills.slice(0, 2)).size, 2);
    assert.match(drawn?.legend[0] ?? "", /^999\.999\.999\.999\.000 /);
    assert.match(drawn?.legend.at(-1) ?? "", / 1\.000\.000\.000\.000\.000$/);
  });
});

suite("extreme options", () => {
  test("refuses limits that are no whole number above zero, and an id that is no text", async () => {
    const [chart] = charts();
    for (const value of [0, -1, 1.5, Number.NaN]) {
      await assert.rejects(render(chart, { limits: { categories: value } }), {
        code: "chart-option",
      });
    }
    const id = { toString: () => "chart" } as unknown as string;
    await assert.rejects(render(chart, { id }), { code: "chart-option" });
  });

  test("keeps the font of a bold weight anywhere from 1 to 1000", async () => {
    const [chart] = charts();
    const design = {
      ...tokens,
      font: { ...tokens.font, weight: { ...tokens.font.weight, bold: "1000" } },
    };
    for (const { tag, attrs } of elements(await render(chart, { design }))) {
      if (tag === "text") assert.match(attrs.style ?? "", /font-family/);
    }
  });

  test("refuses a token length or font family too large for a chart", async () => {
    const [chart] = charts();
    const huge = "9".repeat(30);
    const designs = [
      { ...tokens, font: { ...tokens.font, size: { ...tokens.font.size, chart: `${huge}pt` } } },
      { ...tokens, font: { ...tokens.font, family: { body: "Inter, ".repeat(100) } } },
    ];
    for (const design of designs) {
      await assert.rejects(render(chart, { design }), { code: "chart-design" });
    }
  });
});
