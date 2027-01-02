// The sizes of the smallest text a design prints: captions, a KPI's label, the page's header and
// number (`font.size.small`), and a chart's labels, axes and legend (`font.size.chart`). Below 7 pt,
// such text is hard to read on paper. The PDF still prints, with a warning at the token (#435).
import type { TokenDocument } from "../schema/types.ts";
import { warning, type RenderWarning } from "../warnings.ts";
import { tokenPath } from "./drawing.ts";
import { resolveTokens } from "./dtcg.ts";
import { printedTokens } from "./layers.ts";
import { points, type DimensionValue } from "./values.ts";

/** The least size of the smallest text, in points; the default design's 7.5 pt is above it. */
const SMALLEST_TEXT_PT = 7;

/** The tokens of the smallest text. */
const SMALLEST = new Set(["font.size.small", "font.size.chart"]);

/** Far less than any printer resolves, far more than the rounding of a conversion. */
const ROUNDING = 0.001;

/**
 * A warning for each token of the smallest text that the design sets below SMALLEST_TEXT_PT, at its
 * place in the request, also where it reaches one of the operator's `design` through an alias. A token
 * the design leaves to the default design prints at 7.5 pt.
 */
export function smallTextWarnings(
  tokens: TokenDocument | undefined,
  design?: TokenDocument,
): RenderWarning[] {
  if (tokens === undefined) return [];
  const warnings: RenderWarning[] = [];
  const under = design === undefined ? [] : resolveTokens(design.tokens);
  for (const { path, type, value, from } of printedTokens(under, resolveTokens(tokens.tokens))) {
    const name = path.join(".");
    if (from === undefined || !SMALLEST.has(name) || type !== "dimension") continue;
    if (points(value as DimensionValue) >= SMALLEST_TEXT_PT - ROUNDING) continue;
    const message = `${name} prints text smaller than ${String(SMALLEST_TEXT_PT)} pt.`;
    warnings.push(warning("text-too-small", message, tokenPath(from.join("."))));
  }
  return warnings;
}
