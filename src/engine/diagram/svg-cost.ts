// What an SVG costs Chromium to draw, bounded before it reaches a report. Two things cost time:
//
// - References. A `use`, a mask, a clip path, a marker, a pattern or a filter image draws its
//   target again wherever it is referenced, so references to elements that reference multiply:
//   3 KB of nested masks kept Chromium busy for minutes. Every element counts once for each time
//   it is drawn, through all references, and all together may be no more than a drawing may hold.
// - Layers. A filter or a mask draws its element apart and then over the rest, at a cost by
//   area: on a laptop, an element of 400 by 400 pixels took about 20 ms with a drop shadow or a
//   mask, 40 ms with a blur, 160 ms with turbulence and 2 s with a 9 by 9 convolution. Each layer
//   has a weight by its kind, and their sum is bounded: at the bound, a drawing over a whole page
//   printed in 3 to 6 s. A report with many drawings adds their times; a bound on a whole render is
//   issue #28.
//
// References and layers count from attributes, `style` attributes and the rules of <style>
// elements, each rule for the elements its selector matches. What the check cannot read counts
// against it: a stylesheet it cannot split, a selector it cannot match, a reference to nothing.
// Escapes are refused before (svg.ts), so every reference and property is spelled plainly.

/** References: `url(#id)` in any case, quoted or not; `#id` in an `href` is read separately. */
const URL_REFERENCE = /url\(\s*['"]?#([^'")\s]*)/gi;
/** The fragment inside `url(`, read from where the function's parenthesis ends. */
const FRAGMENT = /\s*['"]?#([^'")\s]*)/;
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
/** Targets that only paint: a reference to one costs one element, whatever it holds. */
const PAINT_ONLY = new Set(["linearGradient", "radialGradient"]);
/** A gradient only paints: one element, however it is drawn. */
const PAINT: Cost = { drawn: 1, layers: 0, depth: 0 };
/** How deep references may lead through referenced elements; drawing programs use two or three. */
const MOST_NESTING = 8;
/**
 * Layers, in units of a drop shadow or a mask: 200 of them over a whole page took 15 to 22 s on
 * a laptop, so 50 take about 5 s. Mermaid's diagrams have a few.
 */
const MOST_LAYERS = 50;
/**
 * Style rules that reference or add layers: each is matched against the whole drawing, which
 * took up to 1.6 s for 128 rules over 50,000 elements. Mermaid writes up to about 35.
 */
const MOST_COSTLY_RULES = 64;
/**
 * A pseudo-class in such a rule's selector: `:has()` alone took the matcher 8 s for one rule
 * over 16,000 elements, and Mermaid's costly rules have none.
 */
const PSEUDO = /:/;
/** At-rules whose rules apply to the drawing; the others hold no rules for its elements. */
const GROUPING = new Set(["media", "supports", "layer", "container", "scope"]);
/** Declarations that may reference or add layers: those are checked in a rule others skip. */
const COSTLY = /url\(|filter|mask/i;

/** What one element adds itself: the ids it references and the layers it draws apart. */
interface Own {
  ids: string[];
  layers: number;
}

/**
 * What drawing an element costs: elements drawn and layer units, through all references, and how
 * many referenced elements deep its references lead.
 */
interface Cost {
  drawn: number;
  layers: number;
  depth: number;
}

/** CSS without comments, outside strings; escapes are refused, so a string ends at its quote. */
function withoutComments(css: string): string {
  let out = "";
  let quote = "";
  for (let at = 0; at < css.length; at += 1) {
    const char = css[at] ?? "";
    if (quote !== "") quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "/" && css[at + 1] === "*") {
      const end = css.indexOf("*/", at + 2);
      at = end === -1 ? css.length : end + 1;
      out += " ";
      continue;
    }
    out += char;
  }
  return out;
}

/** The blocks at the top of a stylesheet: their preludes and bodies, outside strings. */
function blocks(css: string, unreadable: () => Error): { prelude: string; body: string }[] {
  const found: { prelude: string; body: string }[] = [];
  let start = 0;
  let open = 0;
  let depth = 0;
  let quote = "";
  for (let at = 0; at < css.length; at += 1) {
    const char = css[at];
    if (quote !== "") quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "{") {
      if (depth === 0) open = at;
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth < 0) throw unreadable();
      if (depth === 0) {
        found.push({ prelude: css.slice(start, open).trim(), body: css.slice(open + 1, at) });
        start = at + 1;
      }
    } else if (char === ";" && depth === 0) start = at + 1;
  }
  // Chromium closes what is open at the end; the check does not guess
  if (depth !== 0 || quote !== "") throw unreadable();
  return found;
}

/** The style rules of a stylesheet that may reference or add layers, with their bodies. */
function costlyRules(css: string, unreadable: () => Error, nesting = 0): [string, string][] {
  if (nesting > MOST_NESTING) throw unreadable();
  const rules: [string, string][] = [];
  for (const { prelude, body } of blocks(css, unreadable)) {
    if (prelude.startsWith("@")) {
      const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? "";
      if (GROUPING.has(name)) rules.push(...costlyRules(body, unreadable, nesting + 1));
      // keyframes could animate a filter or a mask in; a font or page rule has none
      else if (COSTLY.test(body)) throw unreadable();
    } else if (body.includes("{")) throw unreadable();
    else if (COSTLY.test(body)) {
      if (PSEUDO.test(prelude.replace(/"[^"]*"|'[^']*'/g, ""))) throw unreadable();
      rules.push([prelude, body]);
    }
  }
  return rules;
}

/** The ids an attribute value or a declaration block references with `url(#id)`. */
const urlIds = (text: string) => [...text.matchAll(URL_REFERENCE)].map((match) => match[1] ?? "");

/**
 * The layer units of a filter or mask value: per function by its kind, a filter by its
 * primitives. A value the check cannot read counts as one layer.
 */
function layersOf(property: string, value: string, document: Document): number {
  const text = value.replace(/!important/i, "").trim();
  if (text === "" || text.toLowerCase() === "none") return 0;
  // a value from a variable or an ancestor could be any filter: it counts as more than all allowed
  if (/\b(?:var|env|attr)\(|^(?:inherit|unset|revert|revert-layer)$/i.test(text)) {
    return Number.POSITIVE_INFINITY;
  }
  if (property !== "filter") return 1;
  let units = 0;
  // each function name read once from its start, so the time stays linear in the value
  for (const match of text.matchAll(/(?<![a-z-])([a-z-]+)\(/gi)) {
    const name = (match[1] ?? "").toLowerCase();
    if (name !== "url") units += name === "blur" ? 2 : 1;
    else {
      const id = new RegExp(FRAGMENT.source, "y");
      id.lastIndex = match.index + match[0].length;
      const found = id.exec(text)?.[1];
      const target = found === undefined ? null : document.getElementById(found);
      units += target?.localName === "filter" ? primitiveUnits(target) : 1;
    }
  }
  return units > 0 ? units : Number.POSITIVE_INFINITY;
}

/** A filter's units: each primitive by its cost, measured as the module's header says. */
function primitiveUnits(filter: Element): number {
  let units = 0;
  for (const primitive of filter.children) {
    const number = (name: string, fallback: number) => {
      const values = (primitive.getAttribute(name) ?? String(fallback)).trim().split(/[\s,]+/);
      const parsed = values.map(Number);
      // a value Chromium might read larger than the check counts as large
      return parsed.every((value) => value >= 0 && value <= 64) ? parsed : [64, 64];
    };
    if (primitive.localName === "feTurbulence") units += 8 + (number("numOctaves", 1)[0] ?? 64);
    else if (primitive.localName === "feConvolveMatrix") {
      const [x = 64, y = x] = number("order", 3);
      units += x * y;
    } else if (/Lighting$/.test(primitive.localName)) units += 5;
    else units += primitive.localName === "feGaussianBlur" ? 2 : 1;
  }
  return Math.max(units, 1);
}

/** What the declarations of a rule or a `style` attribute add to an element. */
function declared(declarations: string, document: Document): Own {
  let layers = 0;
  for (const declaration of declarations.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon === -1) continue;
    const property = declaration
      .slice(0, colon)
      .trim()
      .toLowerCase()
      .replace(/^-webkit-/, "");
    const value = declaration.slice(colon + 1);
    if (property === "filter" || property === "backdrop-filter") {
      layers += layersOf("filter", value, document);
    } else if (property === "mask" || property === "mask-image") {
      layers += layersOf("mask", value, document);
    }
  }
  return { ids: urlIds(declarations), layers };
}

/** An id as drawing programs and Mermaid write them; any other cannot be resolved for sure. */
const PLAIN_ID = /^[\w.:-]+$/;

/** What each element adds itself, from its attributes and from the rules that match it. */
function ownCosts(elements: Element[], document: Document, refuse: (reason: string) => Error) {
  const unreadable = () => refuse("a stylesheet the check cannot read");
  const own = new Map<Element, Own>();
  for (const element of elements) {
    const ids: string[] = [];
    let layers = 0;
    for (const attribute of element.attributes) {
      const isHref =
        attribute.localName === "href" &&
        (attribute.namespaceURI === null || attribute.namespaceURI === XLINK_NAMESPACE);
      const value = attribute.value.trim();
      if (isHref && value.startsWith("#")) ids.push(value.slice(1));
      else if (attribute.localName === "style") {
        const style = declared(withoutComments(value), document);
        ids.push(...style.ids);
        layers += style.layers;
      } else {
        ids.push(...urlIds(value));
        if (attribute.localName === "filter" || attribute.localName === "mask") {
          layers += layersOf(attribute.localName, value, document);
        }
      }
    }
    if (!ids.every((id) => PLAIN_ID.test(id))) throw refuse("a reference the check cannot read");
    own.set(element, { ids, layers });
  }
  const rules = elements
    .filter((element) => element.localName === "style")
    .flatMap((style) => costlyRules(withoutComments(style.textContent), unreadable));
  if (rules.length > MOST_COSTLY_RULES) throw refuse("too many costly style rules");
  for (const [selector, body] of rules) {
    let matched: Element[];
    try {
      matched = [...document.querySelectorAll(selector)];
    } catch {
      throw unreadable();
    }
    const rule = declared(body, document);
    if (!rule.ids.every((id) => PLAIN_ID.test(id)))
      throw refuse("a reference the check cannot read");
    for (const element of matched) {
      const entry = own.get(element);
      if (entry === undefined) continue;
      entry.ids.push(...rule.ids);
      entry.layers += rule.layers;
    }
  }
  return own;
}

/**
 * Throws `refuse(reason)` when the SVG under `root` draws more than `mostDrawn` elements through
 * its references, or more layers than MOST_LAYERS, or references nothing, deeper than
 * MOST_NESTING or in a loop.
 */
export function checkCost(
  root: Element,
  mostDrawn: number,
  refuse: (reason: string) => Error,
): void {
  const document = root.ownerDocument;
  const elements = [root, ...root.querySelectorAll("*")];
  const own = ownCosts(elements, document, refuse);
  const costs = new Map<Element, Cost>();
  const open = new Set<Element>();
  const add = (total: Cost, more: Cost) => {
    total.drawn += more.drawn;
    total.layers += more.layers;
    total.depth = Math.max(total.depth, more.depth);
    if (total.drawn > mostDrawn) throw refuse("references that draw too much");
    if (total.layers > MOST_LAYERS) throw refuse("too many filters or masks");
  };
  // what one element costs, with what it references, but not its children
  const alone = (element: Element): Cost => {
    const { ids = [], layers = 0 } = own.get(element) ?? {};
    const total = { drawn: 1, layers, depth: 0 };
    for (const id of ids) {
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
    const total = { drawn: 0, layers: 0, depth: 0 };
    for (const element of [target, ...target.querySelectorAll("*")]) add(total, alone(element));
    open.delete(target);
    total.depth += 1;
    // and the depth counted holds when they lead to elements counted before
    if (total.depth > MOST_NESTING) throw refuse("references nested too deep");
    costs.set(target, total);
    return total;
  };
  // every element as the drawing has it; a referenced one counts here too, which errs on the safe side
  const total = { drawn: 0, layers: 0, depth: 0 };
  for (const element of elements) add(total, alone(element));
}
