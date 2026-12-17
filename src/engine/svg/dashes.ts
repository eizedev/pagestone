// How many dashes the strokes of a drawing draw. A dash array draws its dashes along the whole
// stroke, so a few bytes such as `stroke-dasharray="0.01"` on a long path stand for millions:
// fifty paths that cost 50 elements drew 19 million dashes, 106 MB of PDF and 1.6 GB in Chromium.
// A dash array is inherited, so each element takes the densest of its own, its ancestors' and the
// stylesheets' rules; cost.ts weighs what it draws by the length of its stroke (length.ts). Chromium
// also reads the whole list each time it draws a dashed stroke, so the longest list counts too.
import type { Own } from "./references.ts";
import type { SheetCosts } from "./sheet.ts";
import { lengthInPixels } from "./units.ts";

/** The entries of a dash array, none for a keyword such as `none` or `inherit`. */
export function dashEntries(value: string): string[] {
  const entries = value
    .replace(/!\s*important\s*$/i, "")
    .split(/[\s,]+/)
    .filter((entry) => entry !== "");
  const keyword = /^(?:none|inherit|initial|unset|revert(?:-layer)?)$/i.test(entries[0] ?? "");
  return keyword ? [] : entries;
}

/**
 * The dashes a dash array draws per unit of length: half its entries, each pair a dash and a gap,
 * over their sum, the list doubled when it has an odd number. 0 for none, or for entries that add
 * up to nothing, which Chromium draws as a plain stroke. Infinity for an entry the check cannot
 * convert to a length, such as `5%` or `1em`.
 */
export function dashDensity(value: string): number {
  const entries = dashEntries(value);
  if (entries.length === 0) return 0;
  // a negative entry makes Chromium draw the stroke whole: counting it as positive is on the safe side
  const lengths = entries.map((entry) => Math.abs(lengthInPixels(entry)));
  if (lengths.some((length) => !Number.isFinite(length))) return Infinity;
  const sum = lengths.reduce((total, length) => total + length, 0);
  if (sum === 0) return 0;
  // doubling an odd list doubles both its entries and its sum, so the ratio stays
  return entries.length / 2 / sum;
}

/**
 * Each element's densest dash array (`dashes`) or longest one (`dashLength`), from its own, its
 * ancestors' and the stylesheets'.
 */
export function dashesOf(
  elements: Element[],
  own: Map<Element, Own>,
  sheets: SheetCosts,
  measure: "dashes" | "dashLength",
): Map<Element, number> {
  const dashes = new Map<Element, number>();
  // a use passes its dash array to the content it draws, wherever that stands in the tree
  let used = 0;
  for (const element of elements) {
    const parent = element.parentElement === null ? 0 : (dashes.get(element.parentElement) ?? 0);
    let density = Math.max(
      parent,
      own.get(element)?.pictures[measure] ?? 0,
      sheets.every.pictures[measure],
    );
    for (const rule of sheets.matched.get(element) ?? [])
      density = Math.max(density, rule.pictures[measure]);
    dashes.set(element, density);
    if (element.localName === "use") used = Math.max(used, density);
  }
  if (used > 0)
    for (const [element, density] of dashes) dashes.set(element, Math.max(density, used));
  return dashes;
}
