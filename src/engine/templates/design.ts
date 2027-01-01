// The design a document prints in: the request's over the operator's, with the fonts it names.
import type { BlockContext } from "../blocks/context.ts";
import { familiesOf, fontsInUse, printingIn } from "../fonts/in-use.ts";
import type { TokenDocument } from "../schema/types.ts";
import { fontFamilyWarnings } from "../tokens/font-family.ts";
import { layered } from "../tokens/layers.ts";
import { smallTextWarnings } from "../tokens/small-text.ts";
import { warning } from "../warnings.ts";
import { drawingsOf } from "./diagrams.ts";
import type { DocumentInput, DocumentOptions } from "./document.ts";

/** Warns when the document's drawings print without a font of the operator's (fonts/in-use.ts). */
function warnOfDrawings({ warn }: BlockContext): void {
  const { leftOut = [] } = fontsInUse() ?? {};
  if (leftOut.length === 0) return;
  const families = leftOut.join(", ");
  const message = `The diagrams and SVG drawings print without the font ${families}: each carries a copy of its files, and together these are too large. Smaller files, such as WOFF2, leave room for more.`;
  warn?.(warning("report-fonts-too-large", message));
}

/**
 * Calls `work` with the design the document prints in, the request's over the operator's, and with
 * the operator's fonts it names in use (fonts/in-use.ts), after the warnings of the request's design
 * (tokens/small-text.ts, tokens/font-family.ts).
 */
export function inDesign<T>(
  { report, tokens }: DocumentInput,
  context: BlockContext,
  options: DocumentOptions,
  work: (tokens: TokenDocument | undefined) => T,
): T {
  const { design, fonts = {} } = options;
  // the operator's own design warns nobody here: who sends a request cannot change it
  const own = familiesOf(fonts);
  for (const warned of [...smallTextWarnings(tokens, design), ...fontFamilyWarnings(tokens, own)])
    context.warn?.(warned);
  const inFonts = (printed: TokenDocument | undefined) => {
    warnOfDrawings(context);
    return work(printed);
  };
  return printingIn(layered(design, tokens), fonts, inFonts, () =>
    drawingsOf(report, context, options),
  );
}
