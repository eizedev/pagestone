// A chart's look comes from the design tokens: every painted colour, the font and its sizes. Fills
// that lack contrast against the page get an outline, labels on a fill take the text colour that
// stands out on it, and a token value that is no plain colour or font name is refused before it
// can reach an SVG attribute.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { chartTheme, outline, textOn } from "../../../src/engine/charts/theme.ts";
import { contrastRatio, MIN_CONTRAST } from "../../../src/engine/tokens/contrast.ts";
import { srgb } from "../../../src/engine/tokens/dtcg.ts";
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

/** An rgb() colour on the heatmap's scale from the subtle surface to the accent. */
function onScale(colour: string): boolean {
  const match = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(colour);
  if (!match) return false;
  const [from, to] = [srgb(theme.subtle).components, srgb(theme.accent).components];
  // t from the red channel, which changes most between the two
  const t = (Number(match[1]) / 255 - from[0]) / (to[0] - from[0]);
  return [1, 2, 3].every((i) => {
    const expected = (from[i - 1] ?? 0) + ((to[i - 1] ?? 0) - (from[i - 1] ?? 0)) * t;
    return Math.abs(Number(match[i]) / 255 - expected) < 3 / 255;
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
      { ...tokens, color: { ...tokens.color, chart: { "1": "red" } } },
      { ...tokens, font: { ...tokens.font, family: { body: 'Inter"><script>alert(1)</script>' } } },
      {
        ...tokens,
        font: { ...tokens.font, family: { body: "Inter; fill:url(https://example.com)" } },
      },
      { ...tokens, font: { ...tokens.font, size: { ...tokens.font.size, small: "calc(1em)" } } },
    ];
    for (const design of designs) {
      await assert.rejects(render(chart, { design }), { name: "ChartError", code: "chart-design" });
    }
  });
});

suite("line contrast", () => {
  test("lays a casing in the strong line colour under every line that lacks contrast against the page", async () => {
    // one series per colour of the default design, light and dark ones
    const series = theme.series.map((_, i) => ({
      name: `series ${String(i + 1)}`,
      values: [i, i + 1, i],
    }));
    const svg = await render({ type: "line", categories: ["a", "b", "c"], series });
    const lines = elements(svg).filter(
      ({ attrs }) => attrs.fill === "none" && attrs.d !== undefined,
    );
    const casing = String(theme.stroke.strong + 2 * theme.stroke.thin);
    const casings = lines.filter(
      (l) => l.attrs.stroke === theme.lineStrong && l.attrs["stroke-width"] === casing,
    );
    const faint = theme.series.filter(
      (colour) => contrastRatio(srgb(colour), srgb(theme.page)) < MIN_CONTRAST.graphic,
    );
    assert.ok(faint.length > 0, "the default design has light series colours");
    assert.equal(casings.length, faint.length);
    // each casing lies under the line it serves: the same path, drawn earlier
    for (const colour of faint) {
      const line = lines.findIndex((l) => l.attrs.stroke === colour);
      const under = casings.find((c) => c.attrs.d === lines[line]?.attrs.d);
      assert.ok(under && lines.indexOf(under) < line, `casing under ${colour}`);
    }
    // the legend names the series only, not their casings
    for (const { name } of series) assert.equal(svg.split(`>${name}<`).length - 1, 1, name);
  });
});
