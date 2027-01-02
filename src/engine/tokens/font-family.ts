// The fonts a design names (#557). Pagestone brings its fonts with it (PRODUCT.md, principle 3)
// and embeds only those (fonts/faces.ts) and the operator's (fonts/folder.ts): Inter and JetBrains
// Mono always, one of the operator's where the design names it, and the symbol font DejaVu Sans only
// for a character they lack (fonts/embed.ts). A family list prints in its first family
// that is embedded or installed, so a list that starts with another family, a generic one such as
// `sans-serif` or DejaVu Sans included, prints in a font of the machine where it has one. Whether
// it has one is not checked: the warning would then differ by machine, as the PDF does.
import type { TokenDocument } from "../schema/types.ts";
import { FACES } from "../fonts/faces.ts";
import { warning, type RenderWarning } from "../warnings.ts";
import { tokenPath } from "./drawing.ts";
import { resolveTokens } from "./dtcg.ts";

/**
 * The families every document embeds, in lower case: CSS matches family names without regard to
 * case. The symbol font is left out: a document embeds it only for a character these lack.
 */
const EMBEDDED = new Set(Object.values(FACES).map(({ family }) => family.toLowerCase()));

/**
 * The font family tokens of the design whose first family is not always embedded, and that family.
 * `own` are the families of the operator's fonts, in lower case: a document embeds those it names.
 */
export function otherFamilies(
  tokens: TokenDocument | undefined,
  own: ReadonlySet<string>,
): { readonly path: readonly string[]; readonly family: string }[] {
  return (tokens === undefined ? [] : resolveTokens(tokens.tokens)).flatMap(
    ({ path, type, value }) => {
      if (type !== "fontFamily") return [];
      const [family = ""] = typeof value === "string" ? [value] : (value as readonly string[]);
      const known = family.toLowerCase();
      return EMBEDDED.has(known) || own.has(known) ? [] : [{ path, family }];
    },
  );
}

/**
 * A warning for each font family token of the design whose first family is not always embedded, at
 * its place in the request. A token the design leaves to the default design prints in Inter or
 * JetBrains Mono.
 */
export function fontFamilyWarnings(
  tokens: TokenDocument | undefined,
  own: ReadonlySet<string> = new Set(),
): RenderWarning[] {
  return otherFamilies(tokens, own).map(({ path }) => {
    const name = path.join(".");
    const message =
      `${name} starts with a font family that is not always embedded: its text prints in that ` +
      "family only where the machine has it, otherwise in the next family of the list.";
    return warning("text-font-unavailable", message, tokenPath(name));
  });
}
