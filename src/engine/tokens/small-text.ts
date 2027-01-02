// The sizes of the smallest text a design prints: captions, a KPI's label, the page's header and
// number (`font.size.small`), and a chart's labels, axes and legend (`font.size.chart`). Below 7 pt,
// such text is hard to read on paper. The PDF still prints, with a warning (#435).
import type { TokenDocument } from "../schema/types.ts";
import { resolveTokens } from "./dtcg.ts";
import { printedTokens } from "./layers.ts";
import { points, type DimensionValue } from "./values.ts";

/** The least size of the smallest text, in points; the default design's 7.5 pt is above it. */
const SMALLEST_TEXT_PT = 7;

/** The tokens of the smallest text. */
const SMALLEST = new Set(["font.size.small", "font.size.chart"]);

/** Far less than any printer resolves, far more than the rounding of a conversion. */
const ROUNDING = 0.001;

/** A token that prints text too small. */
export interface SmallText {
  /** The token in the design that gives it its size: itself, or the one an alias of `below` leads to. */
  readonly path: readonly string[];
  readonly message: string;
}

/**
 * Each token of the smallest text that the design `tokens` sets below SMALLEST_TEXT_PT, also where it
 * reaches one of the design `below` through an alias. A token neither sets prints at 7.5 pt.
 */
export function smallTexts(tokens: TokenDocument | undefined, below?: TokenDocument): SmallText[] {
  if (tokens === undefined) return [];
  const under = below === undefined ? [] : resolveTokens(below.tokens);
  return printedTokens(under, resolveTokens(tokens.tokens)).flatMap(
    ({ path, type, value, from }) => {
      const name = path.join(".");
      if (from === undefined || !SMALLEST.has(name) || type !== "dimension") return [];
      if (points(value as DimensionValue) >= SMALLEST_TEXT_PT - ROUNDING) return [];
      const message = `${name} prints text smaller than ${String(SMALLEST_TEXT_PT)} pt.`;
      return [{ path: from, message }];
    },
  );
}
