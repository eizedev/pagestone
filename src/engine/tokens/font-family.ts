// The fonts a design names (#557). Pagestone brings its fonts with it (PRODUCT.md, principle 3)
// and embeds only those (fonts/faces.ts). A family list prints in its first family that is bundled
// or installed: a bundled family always, any other only where the machine has it. Whether the
// machine has one is not checked: that would make the warning, like the PDF, differ by machine. A design whose list starts
// with another family, a generic one such as `sans-serif` included, prints in a font of the machine,
// which differs from machine to machine. The PDF still prints, with a warning at the token.
import type { TokenDocument } from "../schema/types.ts";
import { FACES, SYMBOL_FACES } from "../fonts/faces.ts";
import { warning, type RenderWarning } from "../warnings.ts";
import { tokenPath } from "./drawing.ts";
import { resolveTokens } from "./dtcg.ts";

/** The bundled families, in lower case: CSS matches family names without regard to case. */
const BUNDLED = new Set(
  [...Object.values(FACES), ...SYMBOL_FACES].map(({ family }) => family.toLowerCase()),
);

/**
 * A warning for each font family token of the design whose first family is not a bundled one, at
 * its place in the request. A token the design leaves to the default design prints in Inter or
 * JetBrains Mono.
 */
export function fontFamilyWarnings(tokens: TokenDocument | undefined): RenderWarning[] {
  const warnings: RenderWarning[] = [];
  for (const { path, type, value } of tokens === undefined ? [] : resolveTokens(tokens.tokens)) {
    if (type !== "fontFamily") continue;
    const [first = ""] = typeof value === "string" ? [value] : (value as readonly string[]);
    if (BUNDLED.has(first.toLowerCase())) continue;
    const name = path.join(".");
    const message = `${name} starts with a font family that is not bundled: its text prints in that family only where the machine has it, otherwise in the next family of the list.`;
    warnings.push(warning("font-unavailable", message, tokenPath(name)));
  }
  return warnings;
}
