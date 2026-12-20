// The name probably meant by a name nobody knows: within three edits, as a typo is. The settings'
// problems (check.ts) and the variables nothing reads (unread.ts) suggest it.
import { NAMED } from "../util/printable.ts";

/** The number of edits that turn `a` into `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost);
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** The name in `names` within three edits of `name`, the nearest first; none for a long name. */
export function nearest(name: string, names: Iterable<string>): string | undefined {
  if (name.length > NAMED) return undefined;
  let best: string | undefined;
  // up to three edits: a slip of a letter or two, not another word
  let bestDistance = 4;
  for (const candidate of names) {
    const edits = distance(name.toLowerCase(), candidate.toLowerCase());
    if (edits < bestDistance) [best, bestDistance] = [candidate, edits];
  }
  return best;
}
