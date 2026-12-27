// The look of a diagram: the default design's, or the request's laid over it, each value checked
// as a chart checks it, and refused with diagram-design at the token; a report draws its diagrams
// in it, and a check refuses a design its diagrams cannot use.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DiagramDesignError } from "../../../src/engine/diagram/errors.ts";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import { diagramTheme } from "../../../src/engine/diagram/theme.ts";
import { describeError } from "../../../src/engine/errors.ts";
import { mermaidConfig } from "../../../src/engine/pdf/chromium/mermaid-config.ts";
import { contrastRatio, MIN_CONTRAST } from "../../../src/engine/tokens/contrast.ts";
import { srgb, type TokenGroup } from "../../../src/engine/tokens/dtcg.ts";
import { defaultLength } from "../../../src/engine/tokens/defaults.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { cssPixels } from "../../../src/engine/tokens/values.ts";
import type { MermaidRenderer } from "../../../src/engine/diagram/renderer.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { Report, TokenDocument } from "../../../src/engine/schema/types.ts";
import { checkDocument, renderDocument } from "../../../src/engine/templates/document.ts";

const colour = (components: number[], alpha?: number) => ({
  $type: "color",
  $value: { colorSpace: "srgb", components, ...(alpha === undefined ? {} : { alpha }) },
});

/** A colour as the theme writes it, six-digit hex, built so it is no literal of a colour. */
const hex = (...channels: number[]) =>
  ["#", ...channels.map((channel) => channel.toString(16).padStart(2, "0"))].join("");

/** A green design with a larger body text. */
const GREEN: TokenGroup = {
  color: {
    text: { default: colour([0, 0.2, 0]) },
    surface: { subtle: colour([0.8, 1, 0.8]) },
    line: { strong: colour([0, 0.4, 0]) },
  },
  font: { size: { body: { $type: "dimension", $value: { value: 11, unit: "pt" } } } },
} as unknown as TokenGroup;

/** What the default design gives a diagram for its series, whose own suite is below. */
const { slices, sliceText, series } = diagramTheme();

suite("the look of a diagram", () => {
  test("the default design gives the values Mermaid drew with before", () => {
    const { color } = tokens;
    assert.deepEqual(diagramTheme(), {
      page: color.surface.page,
      fill: color.surface.subtle,
      text: color.text.default,
      line: color.line.strong,
      slices,
      sliceText: color.text.default,
      series,
      fontFamily: "'Inter', 'DejaVu Sans', sans-serif",
      fontSize: cssPixels({ value: defaultLength("font.size.body"), unit: "pt" }),
    });
  });

  test("a request's design takes the place of the default one, token by token", () => {
    const theme = diagramTheme(GREEN);
    assert.deepEqual(theme, {
      page: tokens.color.surface.page,
      fill: hex(0xcc, 0xff, 0xcc),
      text: hex(0, 0x33, 0),
      line: hex(0, 0x66, 0),
      // the green text is as dark as the default one, and reads on the same slices
      slices,
      sliceText: hex(0, 0x33, 0),
      series: theme.series,
      fontFamily: "'Inter', 'DejaVu Sans', sans-serif",
      fontSize: cssPixels({ value: 11, unit: "pt" }),
    });
    const themeVariables = mermaidConfig(DIAGRAM_LIMITS, theme).themeVariables as Record<
      string,
      unknown
    >;
    assert.deepEqual(
      [themeVariables.primaryColor, themeVariables.secondaryColor, themeVariables.tertiaryColor],
      [hex(0xcc, 0xff, 0xcc), hex(0xcc, 0xff, 0xcc), tokens.color.surface.page],
    );
    // Mermaid ignores a length with more than six decimals
    const size = cssPixels({ value: 11, unit: "pt" }).toFixed(4);
    assert.equal(themeVariables.fontSize, `${size}px`);
  });
});

suite("a value a diagram cannot use", () => {
  test("is refused at its token", () => {
    const seeThrough = { color: { line: { strong: colour([0, 0.4, 0], 0.5) } } };
    assert.throws(
      () => diagramTheme(seeThrough as unknown as TokenGroup),
      (error: unknown) => {
        assert.ok(error instanceof DiagramDesignError);
        assert.deepEqual(describeError(error), {
          code: "diagram-design",
          message: "color.line.strong has an alpha below 1: a diagram needs opaque colours.",
          path: "/tokens/tokens/color/line/strong",
          docs: "https://pagestone.dev/reference/problems/#diagram-design",
        });
        return true;
      },
    );
  });
});

/** A dark design, which keeps the default series colours. */
const DARK = {
  color: {
    text: { default: colour([0.95, 0.96, 0.98]) },
    surface: { page: colour([0.06, 0.09, 0.16]) },
  },
} as unknown as TokenGroup;

suite("the series colours of a diagram", () => {
  const ratio = (a: string, b: string) => contrastRatio(srgb(a), srgb(b));
  const seriesTokens = Object.entries(tokens.color.chart)
    .filter(([name]) => name !== "negative")
    .map(([, value]) => value);

  for (const [name, design] of Object.entries({ default: undefined, dark: DARK, green: GREEN })) {
    test(`stand out in the ${name} design: text on a slice, a bar or line on the page`, () => {
      const theme = diagramTheme(design);
      // Mermaid takes twelve: no slice looks like another, also after the design's last colour
      assert.equal(new Set(theme.slices).size, 12);
      for (const slice of theme.slices) {
        const contrast = ratio(theme.sliceText, slice);
        assert.ok(contrast >= MIN_CONTRAST.text, `${slice}: ${contrast.toFixed(1)}`);
      }
      assert.equal(new Set(theme.series).size, seriesTokens.length);
      for (const plot of theme.series) {
        const contrast = ratio(plot, theme.page);
        assert.ok(contrast >= MIN_CONTRAST.graphic, `${plot}: ${contrast.toFixed(1)}`);
      }
    });
  }

  test("an xychart takes the design's own first, the second far from the first", () => {
    const { chart } = tokens.color;
    // the pink line of a chart with bars, not the yellow, which is weak on white, nor the dark blue
    assert.deepEqual(series.slice(0, 4), [chart[1], chart[5], chart[3], chart[7]]);
    const dark = diagramTheme(DARK).series;
    assert.deepEqual(dark.slice(0, 2), [chart[1], chart[2]]);
  });
});

suite("the series colours of an unusual design", () => {
  test("a colour with alpha, which a chart refuses, shows as it looks on the page", () => {
    const tree = { color: { chart: { "1": colour([0, 0, 0], 0.6) } } } as unknown as TokenGroup;
    assert.equal(diagramTheme(tree).series[0], hex(0x66, 0x66, 0x66));
  });

  test("a pale text colour leaves the slices as they are, and their shares take a stronger one", () => {
    for (const grey of [0.42, 0.45, 0.6]) {
      const faint = { color: { text: { default: colour([grey, grey, grey]) } } };
      const theme = diagramTheme(faint as unknown as TokenGroup);
      assert.deepEqual([theme.slices, theme.sliceText], [slices, sliceText]);
      const config = mermaidConfig(DIAGRAM_LIMITS, theme);
      const variables = config.themeVariables as Record<string, unknown>;
      assert.equal(variables.pieSectionTextColor, sliceText);
    }
  });

  test("a text colour that reads after a small step leaves the shares in it", () => {
    const text = hex(0x37, 0x41, 0x51);
    const slate = { color: { text: { default: colour([0x37 / 255, 0x41 / 255, 0x51 / 255]) } } };
    const theme = diagramTheme(slate as unknown as TokenGroup);
    assert.equal(theme.sliceText, text);
    assert.equal(new Set(theme.slices).size, 12);
    for (const slice of theme.slices) {
      const contrast = contrastRatio(srgb(text), srgb(slice));
      assert.ok(contrast >= MIN_CONTRAST.text, `${slice}: ${contrast.toFixed(1)}`);
      assert.ok(contrastRatio(srgb(slice), srgb(theme.page)) > 1.05, `${slice} on the page`);
    }
  });

  test("a token that is no colour, which a chart refuses, is left out", () => {
    const number = { $type: "number", $value: 3 };
    const chartOf = (names: string[]) =>
      diagramTheme({
        color: { chart: Object.fromEntries(names.map((name) => [name, number])) },
      } as unknown as TokenGroup);
    const names = Object.keys(tokens.color.chart).filter((name) => name !== "negative");
    assert.equal(chartOf(["2"]).series.length, names.length - 1);
    assert.deepEqual([chartOf(names).slices, chartOf(names).series], [slices, series]);
  });
});

suite("the lengths of a diagram", () => {
  test("reads the body size in every unit and with every digit a token takes", () => {
    for (const [value, unit] of [
      [0.5, "rem"],
      [23.799999999999997, "pt"],
    ] as const) {
      const tree = {
        font: { size: { body: { $type: "dimension", $value: { value, unit } } } },
      } as unknown as TokenGroup;
      assert.equal(diagramTheme(tree).fontSize, cssPixels({ value, unit }));
    }
  });
});

suite("a report's diagrams in its design", () => {
  const report: Report = {
    schemaVersion: 1,
    sections: [
      { blocks: [{ type: "diagram", format: "mermaid", content: "flowchart LR\n  A --> B" }] },
    ],
  };
  const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
  const designOf = (tree: TokenGroup): TokenDocument => ({ schemaVersion: 1, tokens: tree });

  test("are drawn in the request's design", async () => {
    const themes: unknown[] = [];
    const mermaid: MermaidRenderer = {
      renderMermaid(_source, _limits, options) {
        themes.push(options?.theme);
        return Promise.resolve('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
      },
    };
    await renderDocument({ report, tokens: designOf(GREEN) }, context, { mermaid });
    assert.deepEqual(themes, [diagramTheme(GREEN)]);
  });

  test("fail a check on a design they cannot use, which a report without diagrams passes", async () => {
    const seeThrough = { color: { surface: { subtle: colour([1, 1, 1], 0.5) } } };
    const design = designOf(seeThrough as unknown as TokenGroup);
    await assert.rejects(checkDocument({ report, tokens: design }, context), {
      code: "diagram-design",
      path: "/tokens/tokens/color/surface/subtle",
    });
    const plain: Report = {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "heading", text: "A" }] }],
    };
    await checkDocument({ report: plain, tokens: design }, context);
  });
});
