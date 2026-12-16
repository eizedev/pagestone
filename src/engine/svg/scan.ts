// The bounds of the parser, checked on the text before anything parses it: jsdom's time grows with
// the square of the nesting and of the attributes of one element, and the parse blocks Node.js.
import { SvgRefusal } from "./refusal.ts";
import type { SvgLimits } from "./limits.ts";

/** The end of the tag that starts at `at`, outside quoted values, and its number of attributes. */
function tagEnd(xml: string, at: number): { end: number; attributes: number } {
  let end = at + 1;
  let attributes = 0;
  for (let quote = ""; end < xml.length; end += 1) {
    const char = xml[end];
    if (quote !== "") quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "=") attributes += 1;
    else if (char === ">") break;
  }
  return { end, attributes };
}

/**
 * Counts elements and nesting in one pass over the text and throws an SvgRefusal over a bound. In
 * well-formed XML every `<` starts markup, so the count matches what the parser would build;
 * declarations, comments and processing instructions are refused, since a DOCTYPE could define
 * entities. A caller's drawing has what drawing programs write of them removed first (editor.ts).
 */
export function scan(xml: string, limits: SvgLimits): void {
  let depth = 0;
  let elements = 0;
  let all = 0;
  for (let at = xml.indexOf("<"); at !== -1; at = xml.indexOf("<", at + 1)) {
    const next = xml[at + 1];
    if (next === "!" || next === "?") throw new SvgRefusal("a declaration or comment");
    if (next === "/") {
      depth -= 1;
      continue;
    }
    elements += 1;
    const { end, attributes } = tagEnd(xml, at);
    if (xml[end - 1] !== "/") depth += 1;
    all += attributes;
    const over = [
      depth > limits.depth,
      elements > limits.elements,
      attributes > limits.attributes,
      all > limits.allAttributes,
    ];
    if (over.includes(true)) throw new SvgRefusal("too deep or too large");
    at = end;
  }
}

/**
 * The bounds of nesting and elements on a tree that is already parsed: a chart's SVG, which
 * Pagestone's own renderer wrote within the chart's limits (charts/limits.ts) and DOMPurify parsed.
 * Its attributes are bounded by those limits instead: ECharts writes more of them than a drawing
 * may hold, most of which the chart's profile drops.
 */
export function scanTree(root: Element, limits: SvgLimits): void {
  let elements = 0;
  const walk = (element: Element, depth: number): void => {
    elements += 1;
    if (depth > limits.depth || elements > limits.elements) {
      throw new SvgRefusal("too deep or too large");
    }
    for (const child of element.children) walk(child, depth + 1);
  };
  walk(root, 1);
}
