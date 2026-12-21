// A chart's look comes from the design tokens: every painted colour, the font and its sizes. Fills
// that lack contrast against the page get an outline, labels on a fill take the text colour that
// stands out on it, and a token value that is no plain colour or font name is refused before it
// can reach an SVG attribute.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { ChartError } from "../../../src/engine/charts/limits.ts";
import { chartDesign, chartTheme, outline, textOn } from "../../../src/engine/charts/theme.ts";
import { contrastRatio, MIN_CONTRAST } from "../../../src/engine/tokens/contrast.ts";
import { srgb } from "../../../src/engine/tokens/dtcg.ts";
import { cssPixels } from "../../../src/engine/tokens/values.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { charts, render } from "./fixtures.ts";
import { elements, type SvgElement } from "./svg-tree.ts";

const theme = chartTheme(tokens);
const TOKEN_COLOURS = new Set(
  [
    theme.page,
    theme.subtle,
    theme.text,
    theme.muted,
    theme.onAccent,
    theme.accent,
    theme.line,
  ].concat(theme.lineStrong, theme.series),
);

/** The colours an element paints with: a stroke of width 0 and a fill of opacity 0 paint nothing. */
function painted({ attrs, clip }: SvgElement): string[] {
  if (clip) return [];
  const fill = attrs["fill-opacity"] === "0" ? undefined : attrs.fill;
  const stroke = attrs["stroke-width"] === "0" ? undefined : attrs.stroke;
  return [fill, stroke, attrs["stop-color"]].filter(
    (colour): colour is string =>
      colour !== undefined && colour !== "none" && !colour.startsWith("url("),
  );
}

/** A colour as six-digit hex; ECharts writes the colours of a gradient as rgb(). */
function hex(colour: string): string {
  const match = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(colour);
  if (!match) return colour.toLowerCase();
  return `#${match
    .slice(1)
    .map((part) => Number(part).toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * A colour on one of the heatmap's scales: from the subtle surface to the accent, or to
 * color.chart.negative for values below 0.
 */
function onScale(colour: string): boolean {
  const channels = srgb(hex(colour)).components;
  const from = srgb(theme.subtle).components;
  return [theme.accent, theme.negative].some((end) => {
    const to = srgb(end).components;
    // t from the channel that changes most between the two
    const most = [0, 1, 2].reduce((a, b) =>
      Math.abs((to[b] ?? 0) - (from[b] ?? 0)) > Math.abs((to[a] ?? 0) - (from[a] ?? 0)) ? b : a,
    );
    const t = ((channels[most] ?? 0) - (from[most] ?? 0)) / ((to[most] ?? 0) - (from[most] ?? 0));
    return [0, 1, 2].every((i) => {
      const expected = (from[i] ?? 0) + ((to[i] ?? 0) - (from[i] ?? 0)) * t;
      return t >= 0 && t <= 1 && Math.abs((channels[i] ?? 0) - expected) < 3 / 255;
    });
  });
}

suite("chart design", () => {
  test("paints only with token colours, and the heatmap with its scale", async () => {
    for (const chart of charts()) {
      for (const colour of elements(await render(chart)).flatMap(painted)) {
        const known =
          TOKEN_COLOURS.has(hex(colour)) || (chart.type === "heatmap" && onScale(colour));
        assert.ok(known, `${chart.type} paints with ${colour}`);
      }
    }
  });

  test("writes text in the body font at the token sizes", async () => {
    const sizes = [theme.size.label, theme.size.title, theme.size.value].map(
      (px) => `${String(px)}px`,
    );
    for (const chart of charts()) {
      for (const { tag, attrs } of elements(await render(chart))) {
        if (tag !== "text") continue;
        assert.ok(attrs.style?.includes(`font-family:${theme.fontFamily}`), `${chart.type} font`);
        const size = /font-size:([^;]+)/.exec(attrs.style ?? "")?.[1] ?? "";
        assert.ok(sizes.includes(size), `${chart.type} font size ${size}`);
      }
    }
  });
});

suite("chart contrast", () => {
  test("outlines every bar and slice whose fill lacks contrast against the page", async () => {
    for (const chart of charts().filter((c) => c.type === "bar" || c.type === "pie")) {
      for (const { attrs } of elements(await render(chart))) {
        const fill = attrs.fill ?? "";
        if (!theme.series.includes(fill) || attrs["stroke-width"] === "0") continue;
        const enough = contrastRatio(srgb(fill), srgb(theme.page)) >= MIN_CONTRAST.graphic;
        if (!enough) assert.equal(attrs.stroke, theme.lineStrong, `${chart.type} outlines ${fill}`);
      }
    }
  });

  test("the outline and the label colour on every series colour have enough contrast", () => {
    for (const colour of theme.series) {
      const { borderColor } = outline(theme, colour);
      assert.ok(contrastRatio(srgb(borderColor), srgb(theme.page)) >= MIN_CONTRAST.graphic, colour);
      const ratio = contrastRatio(srgb(textOn(theme, colour)), srgb(colour));
      assert.ok(ratio >= MIN_CONTRAST.text, `label on ${colour}: ${ratio.toFixed(2)}`);
    }
  });

  test("refuses hostile token values", async () => {
    const [chart] = charts();
    const designs = [
      { ...tokens, color: { ...tokens.color, accent: `${tokens.color.accent}" onload="alert(1)` } },
      { ...tokens, color: { ...tokens.color, accent: "url(https://example.com/x)" } },
      { ...tokens, color: { ...tokens.color, chart: { ...tokens.color.chart, "1": "red" } } },
      { ...tokens, font: { ...tokens.font, family: { body: 'Inter"><script>alert(1)</script>' } } },
      {
        ...tokens,
        font: { ...tokens.font, family: { body: "Inter; fill:url(https://example.com)" } },
      },
      { ...tokens, font: { ...tokens.font, size: { ...tokens.font.size, chart: "calc(1em)" } } },
    ];
    for (const design of designs) {
      await assert.rejects(render(chart, { design }), (error: unknown) => {
        assert.ok(error instanceof ChartError);
        assert.equal(error.code, "chart-design");
        return true;
      });
    }
  });
});

suite("chart fonts", () => {
  test("takes every font name the design tokens take", async () => {
    const [chart] = charts();
    for (const name of [
      "Univers Next Pro 2.0",
      "\u00dcberschrift",
      "\u30d2\u30e9\u30ae\u30ce\u89d2\u30b4",
    ]) {
      const design = { ...tokens, font: { ...tokens.font, family: { body: `"${name}", serif` } } };
      const svg = await render(chart, { design });
      // the SVG's profile keeps the name too: a refused style attribute would be missing
      assert.ok(svg.includes(`font-family:'${name}', serif`), name);
    }
  });
});

suite("chart lengths", () => {
  test("reads every length a dimension token takes: rem, and a number with every digit", async () => {
    // a rem, and the kind of number a script computes; both were refused before
    const tree = {
      space: { "4": { $type: "dimension", $value: { value: 0.5, unit: "rem" } } },
      font: {
        size: { kpi: { $type: "dimension", $value: { value: 23.799999999999997, unit: "pt" } } },
      },
      border: { width: { default: { $type: "dimension", $value: { value: 1e-7, unit: "mm" } } } },
    } as const;
    const design = chartDesign(tree);
    const look = chartTheme(design);
    assert.equal(look.gap.medium, 8);
    assert.equal(look.size.value, cssPixels({ value: 23.799999999999997, unit: "pt" }));
    assert.equal(look.stroke.thin, cssPixels({ value: 1e-7, unit: "mm" }));
    const [chart] = charts();
    assert.ok(chart);
    assert.match(await render(chart, { design }), /<svg/);
  });

  test("reads a length up to 1000 px, and refuses a negative one and one beyond", () => {
    const kpi = (value: number, unit: "pt" | "rem") =>
      chartTheme(
        chartDesign({
          font: { size: { kpi: { $type: "dimension", $value: { value, unit } } } },
        } as const),
      ).size.value;
    assert.equal(kpi(62.5, "rem"), 1000);
    for (const [value, unit] of [
      [-1, "pt"],
      [62.50001, "rem"],
    ] as const) {
      assert.throws(
        () => kpi(value, unit),
        (error: unknown) =>
          error instanceof ChartError &&
          error.code === "chart-design" &&
          error.message.startsWith("font.size.kpi must be a length from 0 to"),
        `${String(value)}${unit}`,
      );
    }
  });
});

/** A dark page, laid over the default design as a request's tokens: its colours swapped round. */
const DARK = {
  color: {
    surface: { page: { $type: "color", $value: srgb(tokens.color.text.default) } },
    line: { strong: { $type: "color", $value: srgb(tokens.color.line.default) } },
    text: { default: { $type: "color", $value: srgb(tokens.color.surface.page) } },
  },
} as const;

suite("line contrast", () => {
  for (const [page, tree] of [
    ["a white page", undefined],
    ["a dark page", DARK],
  ] as const) {
    test(`lays a casing under every line that lacks contrast against ${page}`, async () => {
      const design = chartDesign(tree);
      const look = chartTheme(design);
      // one series per colour of the default design, light and dark ones, the middle value a gap
      const series = look.series.map((_, i) => ({
        name: `series ${String(i + 1)}`,
        values: [i, null, i + 1, i],
      }));
      const svg = await render(
        { type: "line", categories: ["a", "b", "c", "d"], series, area: true },
        { design },
      );
      const lines = elements(svg).filter(({ attrs }) => attrs.fill === "none" && attrs.d);
      const width = String(look.stroke.strong + 2 * look.stroke.thin);
      const faint = look.series.filter(
        (colour) => contrastRatio(srgb(colour), srgb(look.page)) < MIN_CONTRAST.graphic,
      );
      assert.ok(faint.length > 0, `the default colours have faint ones on ${page}`);
      assert.ok(
        contrastRatio(srgb(look.lineStrong), srgb(look.page)) >= MIN_CONTRAST.graphic,
        `the casing stands out from ${page}`,
      );
      // each faint line lies on a casing: the same path in the strong line colour, drawn earlier
      for (const colour of look.series) {
        const line = lines.findLastIndex((l) => l.attrs.stroke === colour);
        const under = lines.findIndex(
          (l, k) =>
            k < line &&
            l.attrs.stroke === look.lineStrong &&
            l.attrs["stroke-width"] === width &&
            l.attrs.d === lines[line]?.attrs.d,
        );
        assert.equal(under >= 0, faint.includes(colour), `casing under ${colour}`);
      }
      // the legend names the series only, not their casings
      for (const { name } of series) assert.equal(svg.split(`>${name}<`).length - 1, 1, name);
    });
  }
});

suite("line casing", () => {
  test("gives a dashed line's casing the same dash", async () => {
    // the second round of colours draws dashed lines; its faint ones lie on casings
    const look = chartTheme(chartDesign(undefined));
    const series = Array.from({ length: 2 * look.series.length }, (_, i) => ({
      name: `series ${String(i + 1)}`,
      values: [i, i + 1],
    }));
    const svg = await render({ type: "line", categories: ["a", "b"], series });
    const casings = elements(svg).filter(
      ({ attrs }) => attrs.fill === "none" && attrs.stroke === look.lineStrong && attrs.d,
    );
    const lines = elements(svg).filter(({ attrs }) => attrs.fill === "none" && attrs.d);
    const dashed = casings.filter(({ attrs }) => attrs["stroke-dasharray"] !== undefined);
    assert.ok(dashed.length > 0, "a dashed casing");
    for (const casing of dashed) {
      const line = lines.find((l) => l !== casing && l.attrs.d === casing.attrs.d);
      assert.equal(casing.attrs["stroke-dasharray"], line?.attrs["stroke-dasharray"]);
    }
  });
});
