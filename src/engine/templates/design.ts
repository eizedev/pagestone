// The design a document prints in: the one of its look, with the fonts it names.
import type { BlockContext } from "../blocks/context.ts";
import { fontsInUse, printingIn } from "../fonts/in-use.ts";
import type { TokenDocument } from "../schema/types.ts";
import { smallTexts } from "../tokens/small-text.ts";
import { warning, type Warn } from "../warnings.ts";
import { drawingsOf } from "./diagrams.ts";
import type { Chosen } from "./chosen.ts";
import { unusedTokenWarnings } from "./findings.ts";
import type { DocumentInput, DocumentOptions } from "./document.ts";

/** Warns when the document's drawings print without a font of the operator's (fonts/in-use.ts). */
function warnOfDrawings({ warn }: BlockContext): void {
  const { leftOut = [] } = fontsInUse() ?? {};
  if (leftOut.length === 0) return;
  const families = leftOut.join(", ");
  const message = `The diagrams and SVG drawings print without the font ${families}: each carries a copy of its files, and together these are too large. Smaller files, such as WOFF2, leave room for more.`;
  warn?.(warning("report-fonts-too-large", message));
}

/** Warns of text too small to read on paper in the template's design. */
function warnOfDesign(design: TokenDocument | undefined, warn: Warn) {
  for (const { message } of smallTexts(design)) {
    warn(warning("text-too-small", `In the template's design, ${message}`));
  }
}

/**
 * Calls `work` with the design of the look, and with the operator's fonts it names in use
 * (fonts/in-use.ts), after the warnings of the design.
 */
export function inDesign<T>(
  { report, template: asked }: DocumentInput,
  { look, template }: Chosen,
  context: BlockContext,
  options: DocumentOptions,
  work: (tokens: TokenDocument | undefined) => T,
): T {
  const { fonts = {} } = options;
  if (context.warn !== undefined) {
    warnOfDesign(look?.design, context.warn);
    // of a template on offer, `template check` says it: whoever sent this one sees only the print
    const sent = typeof asked === "object" ? asked.design : undefined;
    if (sent !== undefined) {
      unusedTokenWarnings(sent, template, "/template/design").forEach(context.warn);
    }
  }
  const inFonts = (printed: TokenDocument | undefined) => {
    warnOfDrawings(context);
    return work(printed);
  };
  return printingIn(look?.design, fonts, inFonts, () => drawingsOf(report, context, options));
}
