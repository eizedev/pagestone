// How many dashes the strokes of a drawing draw. A dash array draws its dashes along the whole
// stroke, so a few bytes such as `stroke-dasharray="0.01"` on a long path stand for millions:
// fifty paths that cost 50 elements drew 19 million dashes, 106 MB of PDF and 1.6 GB in Chromium.
// A dash array is inherited, so each element takes the densest of its own, its ancestors' and the
// stylesheets' rules; cost.ts weighs what it draws by the length of its stroke (length.ts).
import { pixels } from "./length.ts";
import type { Own } from "./references.ts";
import type { SheetCosts } from "./sheet.ts";

/**
 * The most dashes Chromium draws on one stroke: one with more is drawn without them. Measured with
 * the Chromium of playwright-core 1.65.2: a path of 1 million dashes printed them, 1.9 million none.
 */
export const MOST_DASHES = 1_000_000;

/**
 * The dashes a dash array draws per unit of length: half its entries, each pair a dash and a gap,
 * over their sum, the list doubled when it has an odd number. 0 for none, or for entries that add
 * up to nothing, which Chromium draws as a plain stroke. Infinity for an entry the check cannot
 * convert to a length, such as `5%` or `1em`.
 */
export function dashDensity(value: string): number {
  const entries = value
    .replace(/!\s*important\s*$/i, "")
    .split(/[\s,]+/)
    .filter((entry) => entry !== "");
  if (
    entries.length === 0 ||
    /^(?:none|inherit|initial|unset|revert(?:-layer)?)$/i.test(entries[0] ?? "")
  ) {
    return 0;
  }
  const lengths = entries.map((entry) => pixels(entry));
  if (lengths.includes(Infinity)) return Infinity;
  const sum = lengths.reduce((total, length) => total + length, 0);
  if (sum === 0) return 0;
  // doubling an odd list doubles both its entries and its sum, so the ratio stays
  return entries.length / 2 / sum;
}

/** Each element's densest dash array, from its own, its ancestors' and the stylesheets'. */
export function dashesOf(
  elements: Element[],
  own: Map<Element, Own>,
  sheets: SheetCosts,
): Map<Element, number> {
  const dashes = new Map<Element, number>();
  // a use passes its dash array to the content it draws, wherever that stands in the tree
  let used = 0;
  for (const element of elements) {
    const parent = element.parentElement === null ? 0 : (dashes.get(element.parentElement) ?? 0);
    let density = Math.max(
      parent,
      own.get(element)?.pictures.dashes ?? 0,
      sheets.every.pictures.dashes,
    );
    for (const rule of sheets.matched.get(element) ?? [])
      density = Math.max(density, rule.pictures.dashes);
    dashes.set(element, density);
    if (element.localName === "use") used = Math.max(used, density);
  }
  if (used > 0)
    for (const [element, density] of dashes) dashes.set(element, Math.max(density, used));
  return dashes;
}
