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
import type { TokenGroup } from "../../../src/engine/tokens/dtcg.ts";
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

suite("the look of a diagram", () => {
  test("the default design gives the values Mermaid drew with before", () => {
    const { color } = tokens;
    assert.deepEqual(diagramTheme(), {
      page: color.surface.page,
      fill: color.surface.subtle,
      text: color.text.default,
      line: color.line.strong,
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

  test("a value a diagram cannot use is refused at its token", () => {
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
