// What references inside an SVG make Chromium draw. A `use`, a mask, a clip path, a marker, a
// pattern or a filter image draws its target again wherever it is referenced, so references to
// elements that reference multiply: 3 KB of nested masks kept Chromium busy for minutes. Every
// element counts once for each time it is drawn, through all references, and all together may be
// no more than a drawing may hold. References that loop, lead deeper than drawings need or point
// to nothing are refused.
//
// This bounds what grows faster than the drawing. It does not bound what costs time in proportion
// to it, such as many filters, masks, patterns or dashes over a large area: a drawing within the
// bounds can still take Chromium tens of seconds. A time limit on the whole render bounds that
// (#28), as it does for a long table.

/** References: `url(#id)` in any case, quoted or not; `#id` in an `href` is read separately. */
const URL_REFERENCE = /url\(\s*['"]?#([^'")\s]*)/gi;
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
/** Targets that only paint: a reference to one costs one element, whatever it holds. */
const PAINT_ONLY = new Set(["linearGradient", "radialGradient"]);
/** How deep references may lead through referenced elements; drawing programs use two or three. */
const MOST_NESTING = 8;
/** An id as drawing programs and Mermaid write them; any other cannot be resolved for sure. */
const PLAIN_ID = /^[\w.:-]+$/;
/**
 * What draws a marker's content apart: a marker is drawn again at each vertex of its path, so
 * content that filters, masks, clips or references would multiply by the vertices.
 */
const DRAWS_APART = ["filter", "mask", "clip-path"];

/** What drawing an element costs, and how many referenced elements deep its references lead. */
interface Cost {
  drawn: number;
  depth: number;
}

/** A gradient only paints: one element, however it is drawn. */
const PAINT: Cost = { drawn: 1, depth: 0 };

/** The ids an element's attributes reference, its `style` attribute included. */
function referencesOf(element: Element, refuse: (reason: string) => Error): string[] {
  const ids: string[] = [];
  for (const attribute of element.attributes) {
    const isHref =
      attribute.localName === "href" &&
      (attribute.namespaceURI === null || attribute.namespaceURI === XLINK_NAMESPACE);
    const value = attribute.value.trim();
    if (isHref && value.startsWith("#")) ids.push(value.slice(1));
    // a loop, not a spread: an attribute of 2 MiB holds more references than a call takes
    for (const match of value.matchAll(URL_REFERENCE)) ids.push(match[1] ?? "");
  }
  if (!ids.every((id) => PLAIN_ID.test(id))) throw refuse("a reference the check cannot read");
  return ids;
}

/** Refuses a marker whose content draws more than shapes, since it is drawn at every vertex. */
function checkMarker(
  marker: Element,
  ids: Map<Element, string[]>,
  refuse: (reason: string) => Error,
) {
  for (const element of marker.querySelectorAll("*")) {
    const style = element.getAttribute("style") ?? "";
    const apart = DRAWS_APART.some((name) => element.hasAttribute(name) || style.includes(name));
    if (apart || (ids.get(element) ?? []).length > 0) {
      throw refuse("a marker that draws more than shapes");
    }
  }
}

/**
 * Throws `refuse(reason)` when the references of the SVG under `root` draw more than `mostDrawn`
 * elements together, lead deeper than MOST_NESTING, loop or point to nothing.
 */
export function checkReferences(
  root: Element,
  mostDrawn: number,
  refuse: (reason: string) => Error,
): void {
  const document = root.ownerDocument;
  const elements = [root, ...root.querySelectorAll("*")];
  const ids = new Map(elements.map((element) => [element, referencesOf(element, refuse)]));
  for (const marker of root.querySelectorAll("marker")) checkMarker(marker, ids, refuse);
  const costs = new Map<Element, Cost>();
  const open = new Set<Element>();
  const add = (total: Cost, more: Cost, times = 1) => {
    total.drawn += more.drawn * times;
    total.depth = Math.max(total.depth, more.depth);
    if (total.drawn > mostDrawn) throw refuse("references that draw too much");
  };
  // what one element costs, with what it references, but not its children
  const alone = (element: Element): Cost => {
    const total = { drawn: 1, depth: 0 };
    for (const id of ids.get(element) ?? []) {
      const target = document.getElementById(id);
      if (target === null) throw refuse("a reference to nothing");
      add(total, PAINT_ONLY.has(target.localName) ? PAINT : costOf(target));
    }
    return total;
  };
  // what drawing a referenced element costs, with all it holds and references
  const costOf = (target: Element): Cost => {
    const known = costs.get(target);
    if (known !== undefined) return known;
    if (open.has(target)) throw refuse("a reference loop");
    // the stack stays short while references lead to elements not yet counted
    if (open.size >= MOST_NESTING) throw refuse("references nested too deep");
    open.add(target);
    const total = { drawn: 0, depth: 0 };
    for (const element of [target, ...target.querySelectorAll("*")]) add(total, alone(element));
    open.delete(target);
    total.depth += 1;
    // and the depth counted holds when they lead to elements counted before
    if (total.depth > MOST_NESTING) throw refuse("references nested too deep");
    costs.set(target, total);
    return total;
  };
  // every element as the drawing has it; a referenced one counts here too, on the safe side
  const total = { drawn: 0, depth: 0 };
  for (const element of elements) add(total, alone(element));
  // a style rule's reference may apply to every element: what its selector matches is not read.
  // A reference to nothing draws nothing there, like Mermaid's rules for a gradient it left out.
  for (const style of root.querySelectorAll("style")) {
    for (const match of style.textContent.matchAll(URL_REFERENCE)) {
      const target = document.getElementById(match[1] ?? "");
      if (target !== null && !PAINT_ONLY.has(target.localName)) {
        add(total, costOf(target), elements.length);
      }
    }
  }
}
