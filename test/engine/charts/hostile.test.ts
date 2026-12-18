// A caller's labels are text: markup, links, ECharts' own template and rich-text syntax, and long
// or many labels reach the SVG as text, or are refused by a limit. Every chart type is drawn with
// each hostile label in every place a caller can set one, and the SVG is read back as the print
// page's HTML parser reads it.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { plainNames } from "../../../src/engine/charts/echarts/plain-names.ts";
import { CHART_LIMITS, ChartError } from "../../../src/engine/charts/limits.ts";
import { charts, OBJECT_NAMES, render } from "./fixtures.ts";
import { elements, texts } from "./svg-tree.ts";

// the allowlist as this test expects it; a change to the sanitiser's list changes this one too
const ELEMENTS = new Set(
  "svg g defs clipPath linearGradient radialGradient stop path rect circle ellipse line polyline polygon text tspan".split(
    " ",
  ),
);

const HOSTILE = [
  "<script>alert(1)</script>",
  '"><img src=x onerror=alert(1)>',
  "javascript:alert(1)",
  "{a|rich} {b}: {c} {@value}",
  "]]></style><svg onload=alert(1)>",
  "&lt;b&gt; &amp;",
  "<foreignObject><iframe src=https://example.com></iframe></foreignObject>",
];

function assertContained(svg: string): void {
  for (const { tag, attrs } of elements(svg)) {
    assert.ok(ELEMENTS.has(tag), `element ${tag}`);
    for (const name of Object.keys(attrs)) {
      assert.doesNotMatch(name, /^on|href|^xmlns|^class$/i, `attribute ${name} on ${tag}`);
    }
  }
}

suite("hostile labels", () => {
  for (const label of HOSTILE) {
    test(`stay text in every chart type: ${label}`, async () => {
      for (const chart of charts(() => label)) {
        const svg = await render(chart, { width: 1000, height: 600 });
        assertContained(svg);
        // the label is printed as written, as text, in at least one place
        assert.ok(texts(svg).includes(label), `${chart.type} prints the label as text`);
      }
    });
  }
});

/** The own fields of Object, its prototype and the prototype's functions, to see a change in them. */
function builtins(): string {
  const prototype = Object.prototype as unknown as Record<string, unknown>;
  const functions = Object.getOwnPropertyNames(prototype).map((name) => prototype[name]);
  return JSON.stringify(
    [Object, prototype, ...functions].map((each) =>
      typeof each === "function" || (typeof each === "object" && each !== null)
        ? Object.getOwnPropertyNames(each)
        : [],
    ),
  );
}

suite("names Object.prototype has", () => {
  test("are labels as any other, in every chart type, and change no built-in object", async () => {
    const before = builtins();
    for (const name of OBJECT_NAMES) {
      // twice, so that the second chart reads what the first one left in ECharts' caches
      for (const chart of [...charts(() => name), ...charts(() => name)]) {
        const svg = await render(chart);
        assert.ok(texts(svg).includes(name), `${chart.type} prints ${name} as text`);
        assert.equal(builtins(), before, `${chart.type} with ${name}`);
      }
    }
  });

  test("reach ECharts' caches only as plain keys, and a changed ECharts build is named", () => {
    const cache = "function t(t){this._map={}};t.prototype.clear=function(){this._map={}}";
    assert.equal(
      plainNames(cache),
      "function t(t){this._map=Object.create(null)};t.prototype.clear=function(){this._map=Object.create(null)}",
    );
    assert.throws(() => plainNames("this._map=new Map"), /0 LRU caches where 2 were expected/);
  });
});

suite("long labels", () => {
  test("the longest label is shortened in the chart, and a longer one is refused", async () => {
    const longest = "W".repeat(CHART_LIMITS.labelLength);
    for (const chart of charts(() => longest)) {
      const svg = await render(chart);
      assertContained(svg);
      assert.ok(!texts(svg).includes(longest), `${chart.type} shortens the label`);
    }
    for (const chart of charts(() => `${longest}W`)) {
      await assert.rejects(render(chart), { name: "ChartError", code: "chart-label-too-long" });
    }
  });

  test("line breaks make lines, and control characters go", async () => {
    const svg = await render({
      type: "bar",
      categories: ["a\u0000b\u001b[31mc\u0085", "\n".repeat(CHART_LIMITS.labelLength)],
      series: [{ name: "s", values: [1, 2] }],
    });
    assertContained(svg);
    assert.ok(texts(svg).includes("ab[31mc"));
    assert.ok(Buffer.byteLength(svg) < 64 * 1024);
  });
});

const series = (count: number, length: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `s${String(i)}`,
    values: Array<number>(length).fill(i),
  }));
const cats = (length: number) => Array.from({ length }, (_, i) => `c${String(i)}`);

suite("limits", () => {
  test("refuse too many series, categories or values", async () => {
    const cases: [unknown, string][] = [
      [
        { type: "line", categories: cats(2), series: series(CHART_LIMITS.series + 1, 2) },
        "chart-too-many-series",
      ],
      [
        { type: "bar", categories: cats(CHART_LIMITS.categories + 1), series: series(1, 1001) },
        "chart-too-many-categories",
      ],
      [{ type: "bar", categories: cats(1000), series: series(11, 1000) }, "chart-too-many-values"],
      [{ type: "heatmap", x: cats(101), y: cats(100), values: [] }, "chart-too-many-values"],
      [
        { type: "pie", slices: cats(1001).map((label) => ({ label, value: 1 })) },
        "chart-too-many-categories",
      ],
    ];
    for (const [chart, code] of cases) {
      await assert.rejects(
        render(chart),
        (error: unknown) => error instanceof ChartError && error.code === code,
      );
    }
  });
});

suite("output size", () => {
  test("a chart at the value limit renders within the output limit", async () => {
    const svg = await render(
      {
        type: "bar",
        categories: cats(400),
        series: series(CHART_LIMITS.series, 400),
        labels: true,
      },
      { width: 1200, height: 1200 },
    );
    assertContained(svg);
    assert.ok(Buffer.byteLength(svg) <= CHART_LIMITS.outputBytes);
    // 400 categories do not fit side by side: every k-th prints, in full, from the first
    const shown = texts(svg)
      .filter((text) => /^c\d+$/.test(text))
      .map((text) => Number(text.slice(1)));
    const every = shown[1] ?? 0;
    assert.ok(every > 1, shown.join(", "));
    assert.deepEqual(
      shown,
      shown.map((_, i) => i * every),
    );
  });

  test("refuse SVG over the output limit", async () => {
    const [chart] = charts();
    await assert.rejects(render(chart, { limits: { outputBytes: 1000 } }), {
      code: "chart-output-too-large",
    });
  });
});
