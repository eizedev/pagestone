// What references inside an SVG make Chromium draw. A `use`, a mask, a clip path, a marker, a
// pattern or a filter image draws its target again wherever it is referenced, so references to
// elements that reference multiply: 3 KB of nested masks kept Chromium busy for minutes. Every
// element counts once for each time it is drawn, through all references, and all together may be
// no more than a drawing may hold. References that loop, lead deeper than drawings need or point
// to nothing are refused.
//
// This bounds what grows faster than the drawing. It does not bound what costs time in proportion
// to it, such as many filters, masks, patterns or dashes over a large area: a drawing within the
// bounds can still take Chromium tens of seconds. The time limit of the whole render bounds that,
// as it does for a long table.

/** References: `url(#id)` in any case, quoted or not; `#id` in an `href` is read separately. */
const URL_REFERENCE = /url\(\s*['"]?#([^'")\s]*)/gi;
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
/** Targets that only paint: a reference to one costs one element, whatever it holds. */
const PAINT_ONLY = new Set(["linearGradient", "radialGradient"]);
/**
 * How many stops of a gradient count as one element: Chromium paints a gradient of 2,000 stops on
 * 1,000 elements into a PDF the check then cannot read, while gradients of a few stops on every
 * element of a drawing cost little.
 */
const STOPS_PER_ELEMENT = 8;
/** How deep references may lead through referenced elements; drawing programs use two or three. */
const MOST_NESTING = 8;
/** An id as drawing programs and Mermaid write them; any other cannot be resolved for sure. */
const PLAIN_ID = /^[\w.:-]+$/;
/**
 * What draws a marker's content apart: a marker is drawn again at each vertex of its path, and
 * counts by the vertices, but content that filters, masks, clips or references is refused.
 */
const DRAWS_APART = ["filter", "mask", "clip-path"];

/** What drawing an element costs, and how many referenced elements deep its references lead. */
interface Cost {
  drawn: number;
  depth: number;
}

/** A number or a command in path data, read once each, from its start. */
const PATH_TOKEN = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-df-z]/gi;

/**
 * At most how many vertices an element has a marker drawn at: each vertex of a path or a
 * polyline takes a command or a number, so their count bounds it from above.
 */
function verticesOf(element: Element): number {
  const data = `${element.getAttribute("d") ?? ""} ${element.getAttribute("points") ?? ""}`;
  return Math.max(data.match(PATH_TOKEN)?.length ?? 0, 2);
}

/** The markers an element draws once, at its start or end, and in no other attribute. */
function onceMarkers(element: Element): Set<string> {
  const once = new Set<string>();
  const elsewhere = new Set<string>();
  for (const attribute of element.attributes) {
    const ends = attribute.localName === "marker-start" || attribute.localName === "marker-end";
    for (const match of attribute.value.matchAll(URL_REFERENCE)) {
      (ends ? once : elsewhere).add(match[1] ?? "");
    }
  }
  for (const id of elsewhere) once.delete(id);
  return once;
}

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
  // an id twice in one element's attributes, such as its fill and stroke, counts once
  return [...new Set(ids)];
}

/** The elements a marker is drawn on, at their vertices. */
const MARKED = new Set(["path", "line", "polyline", "polygon"]);
const MARKER_PROPERTIES = new Set(["marker", "marker-start", "marker-mid", "marker-end"]);
/**
 * What makes a style attribute more than a list of declarations: a comment, which a string can
 * hide from a reader this simple, and a rule or at-rule, after whose block a declaration starts
 * without a semicolon.
 */
const NOT_DECLARATIONS = /[{}@]|\/\*/;

/**
 * The declarations of a style attribute as [property, value]. Without NOT_DECLARATIONS, every
 * declaration the browser reads starts after a semicolon or at the start, so a split at every
 * semicolon, those in strings too, holds all of them, and some more.
 */
function declarations(style: string): [string, string][] {
  return style.split(";").map((declaration) => {
    const colon = declaration.indexOf(":");
    return [declaration.slice(0, colon).trim().toLowerCase(), declaration.slice(colon + 1).trim()];
  });
}

/**
 * Refuses what lets a marker reach a path past the count of its vertices: a marker property on an
 * element that is no path, such as a group, which every path inside would inherit, and a custom
 * property in a style attribute that references, which a path inside could take with var(). A
 * marker of `none` draws nothing.
 */
function checkMarked(element: Element, refuse: (reason: string) => Error): void {
  const text = element.getAttribute("style") ?? "";
  if (NOT_DECLARATIONS.test(text)) throw refuse("a style attribute that is more than declarations");
  const style = declarations(text);
  if (style.some(([property, value]) => property.startsWith("--") && /url\(/i.test(value))) {
    throw refuse("a custom property that references");
  }
  if (MARKED.has(element.localName)) return;
  const attributes = [...element.attributes].map((attribute): [string, string] => [
    attribute.localName,
    attribute.value.trim(),
  ]);
  const marked = [...attributes, ...style].some(
    ([property, value]) => MARKER_PROPERTIES.has(property) && value.toLowerCase() !== "none",
  );
  if (marked) throw refuse("a marker on an element that is no path");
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

/** The gradients a gradient takes its stops from. */
function gradientsOf(gradient: Element, ids: Map<Element, string[]>): Element[] {
  const document = gradient.ownerDocument;
  return (ids.get(gradient) ?? [])
    .map((id) => document.getElementById(id))
    .filter((next) => next !== null && PAINT_ONLY.has(next.localName)) as Element[];
}

/**
 * The elements references in <style> elements draw, once each, and how often each may be drawn:
 * what a rule's selector matches is not read, so on every element, and a marker at every vertex
 * of every path. Gradients come apart: an element paints with at most two, its fill and its
 * stroke, however many the rules name. A reference to nothing draws nothing there, like Mermaid's
 * rules for a gradient it left out. What a target holds is counted with its own attributes only:
 * a rule that reaches into it is left to the render's time limit.
 */
function styleCosts(
  root: Element,
  elements: Element[],
  costOf: (target: Element) => Cost,
): [Cost, number][] {
  const targets = new Map<Element, number>();
  const gradients = new Set<Element>();
  let vertices: number | undefined;
  for (const style of root.querySelectorAll("style")) {
    for (const match of style.textContent.matchAll(URL_REFERENCE)) {
      const target = root.ownerDocument.getElementById(match[1] ?? "");
      if (target === null) continue;
      if (PAINT_ONLY.has(target.localName)) gradients.add(target);
      else if (target.localName !== "marker") targets.set(target, elements.length);
      else {
        vertices ??= elements.reduce((sum, element) => sum + verticesOf(element), 0);
        targets.set(target, vertices);
      }
    }
  }
  const costs: [Cost, number][] = [...targets].map(([target, times]) => [costOf(target), times]);
  const painted = [...gradients].map(costOf);
  const drawn = 2 * Math.max(0, ...painted.map((cost) => cost.drawn));
  const depth = Math.max(0, ...painted.map((cost) => cost.depth));
  costs.push([{ drawn, depth }, elements.length]);
  return costs;
}

/** Refuses markers on elements that draw no line, and markers that draw more than shapes. */
function checkMarkers(
  elements: Element[],
  ids: Map<Element, string[]>,
  refuse: (reason: string) => Error,
): void {
  for (const element of elements) checkMarked(element, refuse);
  for (const marker of elements.filter((element) => element.localName === "marker")) {
    checkMarker(marker, ids, refuse);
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
  checkMarkers(elements, ids, refuse);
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
    const once = onceMarkers(element);
    for (const id of ids.get(element) ?? []) {
      const target = document.getElementById(id);
      if (target === null) throw refuse("a reference to nothing");
      // marker-mid, the marker shorthand and a style draw a marker at every vertex
      const everyVertex = target.localName === "marker" && !once.has(id);
      add(total, costOf(target), everyVertex ? verticesOf(element) : 1);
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
    if (PAINT_ONLY.has(target.localName)) {
      // a gradient paints with its stops, or with those of the gradient it takes them from; a
      // few stops cost about what one element does
      total.drawn = 1 + Math.ceil(target.querySelectorAll("*").length / STOPS_PER_ELEMENT);
      for (const next of gradientsOf(target, ids)) add(total, costOf(next));
    } else {
      for (const element of [target, ...target.querySelectorAll("*")]) add(total, alone(element));
    }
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
  for (const [cost, times] of styleCosts(root, elements, costOf)) add(total, cost, times);
}
