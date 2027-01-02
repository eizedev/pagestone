// The fonts a design names (#557). Pagestone brings its fonts with it (PRODUCT.md, principle 3)
// and embeds only those (fonts/faces.ts) and the operator's (fonts/folder.ts): Inter and JetBrains
// Mono always, one of the operator's where the design names it, and the symbol font DejaVu Sans only
// for a character they lack (fonts/embed.ts). A family list prints in its first family
// that is embedded or installed, so a list that starts with another family, a generic one such as
// `sans-serif` or DejaVu Sans included, prints in a font of the machine where it has one. Whether
// it has one is not checked: a design would then be right on one machine and not on the next.
import type { TokenDocument } from "../schema/types.ts";
import { FACES } from "../fonts/faces.ts";
import { resolveTokens } from "./dtcg.ts";
import { printedTokens } from "./layers.ts";

/**
 * The families every document embeds, in lower case: CSS matches family names without regard to
 * case. The symbol font is left out: a document embeds it only for a character these lack.
 */
const EMBEDDED = new Set(Object.values(FACES).map(({ family }) => family.toLowerCase()));

/**
 * The font family tokens of the design whose first family is not always embedded, each once, and that
 * family, also where a token of the design `below` reads one through an alias. `own` are the families of
 * the operator's fonts, in lower case: a document embeds those it names.
 */
export function otherFamilies(
  tokens: TokenDocument | undefined,
  own: ReadonlySet<string>,
  below?: TokenDocument,
): { readonly path: readonly string[]; readonly family: string }[] {
  if (tokens === undefined) return [];
  const under = below === undefined ? [] : resolveTokens(below.tokens);
  const found = new Map<string, { path: readonly string[]; family: string }>();
  for (const { type, value, from } of printedTokens(under, resolveTokens(tokens.tokens))) {
    if (from === undefined || type !== "fontFamily") continue;
    const [family = ""] = typeof value === "string" ? [value] : (value as readonly string[]);
    const known = family.toLowerCase();
    if (!EMBEDDED.has(known) && !own.has(known)) found.set(from.join("."), { path: from, family });
  }
  return [...found.values()];
}
