// What each element of a drawing may paint its fill and its stroke with. A fill or a stroke is
// inherited: an element that does not set its own takes its parent's, so a pattern on a group
// is drawn again for every shape inside. Each element gets every target it may take, from its own
// attributes, the stylesheets' rules and its ancestors; cost.ts charges the most expensive.
import type { Own } from "./references.ts";
import { SvgRefusal } from "./refusal.ts";
import type { SheetCosts } from "./sheet.ts";

/** The targets an element may paint with, its own apart from those it is given. */
export interface Paints {
  /** From its own attributes: a loop through one of these is refused. */
  readonly own: readonly string[];
  /** From the stylesheets and its ancestors: inside its own target, such a paint draws nothing. */
  readonly given: readonly string[];
}

/** How many targets one element may paint its fill or its stroke with, all sources together. */
const MOST_PAINTS = 64;

type Side = "fill" | "stroke";

/** The fill or stroke paints of every element of `elements`, which come in document order. */
export function paintsOf(
  side: Side,
  elements: Element[],
  own: Map<Element, Own>,
  sheets: SheetCosts,
): Map<Element, Paints> {
  const paints = new Map<Element, Paints>();
  for (const element of elements) {
    const mine = own.get(element);
    const parent = element.parentElement === null ? undefined : paints.get(element.parentElement);
    // what the element may take from its parent: always counted, since a rule of the stylesheet,
    // a later declaration or a keyword such as unset can undo a paint of its own
    const inherits = [...(parent?.own ?? []), ...(parent?.given ?? [])];
    const given = new Set([
      ...inherits,
      ...sheets.every[side],
      ...(sheets.matched.get(element) ?? []).flatMap((rule) => [...rule[side]]),
    ]);
    const owned = mine?.[side] ?? [];
    if (given.size + owned.length > MOST_PAINTS) {
      throw new SvgRefusal("more paints than the check can weigh");
    }
    paints.set(element, { own: owned, given: [...given] });
  }
  return paints;
}
