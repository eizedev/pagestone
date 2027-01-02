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
import { wearing } from "../operator-design.ts";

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

  test("refuses hostile values of a design", () => {
    const family = (value: string) => ({
      font: { family: { body: { $type: "fontFamily", $value: value } } },
    });
    const colourOf = (value: string) => ({
      color: { text: { default: { $type: "color", $value: value } } },
    });
    for (const tree of [
      family('Inter"><script>alert(1)</script>'),
      family("Inter; fill:url(https://example.com)"),
      colourOf('red" onload="alert(1)'),
      colourOf("url(https://example.com/x)"),
    ]) {
      assert.throws(() => diagramTheme(tree as unknown as TokenGroup), DiagramDesignError);
    }
  });

  test("a template's design takes the place of the default one, token by token", () => {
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
        assert.equal(error.path, "/tokens/color/line/strong");
        assert.deepEqual(describeError(error), {
          code: "diagram-design",
          message: "color.line.strong has an alpha below 1: a diagram needs opaque colours.",
          hint: "Give the token an opaque colour, fewer font names or a length up to 1000 `px`.",
          docs: "https://pagestone.dev/reference/problems/#diagram-design",
        });
        return true;
      },
    );
  });
});

/** A colour in CIELAB (D65), where equal distances look about equally large. */
function lab(value: string): number[] {
  const [r = 0, g = 0, b = 0] = srgb(value).components.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  const [x = 0, y = 0, z = 0] = [
    (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505,
    0.2126 * r + 0.7152 * g + 0.0722 * b,
    (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089,
  ].map((t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116));
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** The CIELAB difference of two colours, a measure of its own beside the one of the theme. */
const apart = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - (lab(b)[i] ?? 0)));

/** A design with a dark page, which keeps the default series colours. */
const onPage = (...page: number[]) =>
  ({
    color: { text: { default: colour([0.95, 0.96, 0.98]) }, surface: { page: colour(page) } },
  }) as unknown as TokenGroup;
const DARK = onPage(0.06, 0.09, 0.16);
const DESIGNS = {
  default: undefined,
  dark: DARK,
  navy: onPage(0.12, 0.23, 0.37),
  slate: onPage(0.28, 0.33, 0.41),
  green: GREEN,
};

suite("the series colours of a diagram", () => {
  const ratio = (a: string, b: string) => contrastRatio(srgb(a), srgb(b));
  const seriesTokens = Object.entries(tokens.color.chart)
    .filter(([name]) => name !== "negative")
    .map(([, value]) => value);

  for (const [name, design] of Object.entries(DESIGNS)) {
    test(`stand out in the ${name} design: text on a slice, a bar or line on the page`, () => {
      const theme = diagramTheme(design);
      // Mermaid takes twelve: no slice looks like another, also after the design's last colour
      assert.equal(theme.slices.length, 12);
      for (const [i, slice] of theme.slices.entries()) {
        for (const other of theme.slices.slice(0, i)) {
          assert.ok(apart(slice, other) > 8, `slice ${String(i + 1)}: ${slice} and ${other}`);
        }
      }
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

suite("the slices of a pie", () => {
  test("with one or two colours of the design, none looks like its neighbour", () => {
    const none = { $type: "number", $value: 1 };
    const only = Object.fromEntries(Object.keys(tokens.color.chart).map((name) => [name, none]));
    const [blue, red] = [colour([0.04, 0.24, 0.57]), colour([0.89, 0, 0.17])];
    for (const chart of [{ "1": blue }, { "1": blue, "2": red }]) {
      for (const page of [colour([1, 1, 1]), colour([0.12, 0.23, 0.37])]) {
        const color = { chart: { ...only, ...chart }, surface: { page } };
        const { slices: shades } = diagramTheme({ color } as unknown as TokenGroup);
        for (const [i, slice] of shades.entries()) {
          const next = shades[(i + 1) % shades.length] ?? "";
          assert.ok(apart(slice, next) > 5, `slice ${String(i + 1)}: ${slice} and ${next}`);
        }
      }
    }
  });

  test("on a page of medium grey, where no ink reads on most shades, some keep a colour", () => {
    const theme = diagramTheme(onPage(0.47, 0.47, 0.47));
    assert.equal(theme.slices.length, 12);
    assert.ok(new Set(theme.slices).size > 1, theme.slices.join(" "));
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

  test("are drawn in the template's design", async () => {
    const themes: unknown[] = [];
    const mermaid: MermaidRenderer = {
      renderMermaid(_source, _limits, options) {
        themes.push(options?.theme);
        return Promise.resolve('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
      },
    };
    await renderDocument({ report }, context, { mermaid, ...wearing(designOf(GREEN)) });
    assert.deepEqual(themes, [diagramTheme(GREEN)]);
  });

  test("fail a check on a design they cannot use, which a report without diagrams passes", async () => {
    const seeThrough = { color: { surface: { subtle: colour([1, 1, 1], 0.5) } } };
    const design = designOf(seeThrough as unknown as TokenGroup);
    await assert.rejects(checkDocument({ report }, context, wearing(design)), {
      code: "diagram-design",
      path: "/tokens/color/surface/subtle",
    });
    const plain: Report = {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "heading", text: "A" }] }],
    };
    await checkDocument({ report: plain }, context, wearing(design));
  });
});
