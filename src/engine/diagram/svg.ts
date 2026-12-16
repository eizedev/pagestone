// The check of an SVG before it reaches a report, and the image it becomes: a diagram's, on what the
// drawing page returned, and a caller's SVG block (blocks/image/). It runs in Node.js, so for a
// diagram it holds even if the page was taken over: the page runs Mermaid with JavaScript on, and
// its answer is untrusted like the source it came from.
//
// The SVG goes into the report as an <img> with a data: address, never inline. An image runs no
// script, loads nothing and keeps its styles to itself, whatever the check below misses. The
// check is a second layer, not complete filtering: it refuses what a drawing in a report never
// needs, and drawings that would take Chromium long to draw.
import { JSDOM } from "jsdom";
import { BODY_FACES, fontStylesheet } from "../fonts/embed.ts";
import { DiagramError } from "./errors.ts";
import { checkReferences } from "./svg-references.ts";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * Elements a diagram may not hold: scripts, HTML (Mermaid's HTML labels), links, which are dead in
 * an image anyway, and animation, which could change the drawing after the check.
 */
const REFUSED_ELEMENTS = new Set([
  ...["script", "foreignObject", "a", "iframe", "object", "embed"],
  ...["set", "animate", "animateMotion", "animateTransform", "discard"],
]);

/**
 * A path in CSS, such as the `d` property: its vertices would escape what the check counts for
 * markers (svg-references.ts), and a drawing writes its paths as attributes.
 */
const CSS_PATH = /\bpath\(/i;

/**
 * CSS that could load something: a `url()` to anything but a fragment of the SVG itself, the other
 * functions that take an address, `@import`, and escapes, which could spell any of them.
 */
const LOADS = /url\(\s*(?!['"]?#)|image-set\(|\bsrc\(|@import|\\/i;

/**
 * Bounds for the parser, checked on the text before it: jsdom's time grows with the square of the
 * nesting and of the attributes of one element, and the parse blocks Node.js. Mermaid's diagrams
 * nest about ten deep, with the root counted, give an element under 30 attributes, and a flowchart
 * with 500 edges has under 2,000 elements.
 */
const MOST_DEPTH = 64;
const MOST_ELEMENTS = 50_000;
const MOST_ATTRIBUTES = 64;
/** All attributes together: the cost of each element's attributes adds up. */
const MOST_ALL_ATTRIBUTES = 100_000;
/**
 * The largest width or height an image may have, and the largest area, in CSS pixels: far beyond
 * any diagram that fits a page, which a template scales down to fit.
 */
const MOST_SIZE = 50_000;
const MOST_AREA = 100_000_000;

/** Why an SVG was refused, in the check's own words: never a part of the SVG. */
export class SvgRefusal extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`refused: ${reason}`);
    this.name = "SvgRefusal";
    this.reason = reason;
  }
}

const refuse = (reason: string) =>
  new DiagramError("diagram-content", {}, { cause: new SvgRefusal(reason) });

/**
 * Counts elements and nesting in one pass over the text. In well-formed XML every `<` starts
 * markup, so the count matches what the parser would build; declarations, comments and processing
 * instructions are refused, since Mermaid writes none and a DOCTYPE could define entities.
 */
function scan(xml: string): void {
  let depth = 0;
  let elements = 0;
  let all = 0;
  for (let at = xml.indexOf("<"); at !== -1; at = xml.indexOf("<", at + 1)) {
    const next = xml[at + 1];
    if (next === "!" || next === "?") throw refuse("a declaration or comment");
    if (next === "/") {
      depth -= 1;
      continue;
    }
    elements += 1;
    const { end, attributes } = tagEnd(xml, at);
    if (xml[end - 1] !== "/") depth += 1;
    all += attributes;
    const over = [
      depth > MOST_DEPTH,
      elements > MOST_ELEMENTS,
      attributes > MOST_ATTRIBUTES,
      all > MOST_ALL_ATTRIBUTES,
    ];
    if (over.includes(true)) throw refuse("too deep or too large");
    at = end;
  }
}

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

/** Why an element or attribute is refused, or undefined when it may stay. */
function refusal(element: Element): string | undefined {
  if (element.namespaceURI !== SVG_NAMESPACE) return "an element outside SVG";
  if (REFUSED_ELEMENTS.has(element.localName)) return `<${element.localName}>`;
  if (element.localName === "style" && CSS_PATH.test(element.textContent)) return "a path in CSS";
  if (CSS_PATH.test(element.getAttribute("style") ?? "")) return "a path in CSS";
  if (element.localName === "style" && LOADS.test(element.textContent)) {
    return "a style that loads something";
  }
  for (const attribute of element.attributes) {
    const name = attribute.localName.toLowerCase();
    if (name.startsWith("on")) return "an event handler";
    if (name === "href" && !attribute.value.trimStart().startsWith("#")) return "a link";
    if (LOADS.test(attribute.value)) {
      return "an attribute that loads something";
    }
  }
  return undefined;
}

/** A diagram's SVG, checked and sized, with the title Mermaid gave it (`accTitle`). */
interface CheckedSvg {
  xml: string;
  title: string;
}

/**
 * Parses the SVG as XML, refuses what an image of a report does not take, and sets its width and
 * height from its viewBox, so the image has a size of its own. Throws a DiagramError
 * "diagram-content" without a path.
 */
export function checkSvg(xml: string): CheckedSvg {
  scan(xml);
  let window: JSDOM["window"];
  try {
    window = new JSDOM(xml, { contentType: "image/svg+xml" }).window;
  } catch {
    // the parser's message quotes the SVG; the reason is enough
    throw refuse("not well-formed XML");
  }
  const root = window.document.documentElement;
  if (root.namespaceURI !== SVG_NAMESPACE || root.localName !== "svg") throw refuse("no SVG");
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const refused = refusal(element);
    if (refused !== undefined) throw refuse(refused);
  }
  checkReferences(root, MOST_ELEMENTS, refuse);
  size(root);
  embedFonts(root);
  const title = root.querySelector(":scope > title")?.textContent ?? "";
  try {
    return { xml: new window.XMLSerializer().serializeToString(root), title };
  } catch {
    throw refuse("not serialisable as XML");
  }
}

/**
 * Sets the width and height of the image from its viewBox, which every Mermaid diagram has, within
 * the bounds. Any size the SVG gave itself goes, with Mermaid's max-width for a web page.
 */
function size(root: Element): void {
  const [, , width = Number.NaN, height = Number.NaN] = (root.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!(width > 0 && height > 0)) throw refuse("no usable viewBox");
  if (width > MOST_SIZE || height > MOST_SIZE || width * height > MOST_AREA) {
    throw refuse("an image larger than any page");
  }
  root.setAttribute("width", String(Math.ceil(width)));
  root.setAttribute("height", String(Math.ceil(height)));
  root.removeAttribute("style");
}

/**
 * Gives the image the body font it was measured in, after the check: an image sees none of the
 * report's fonts, so without its own it would print in whatever font the machine has.
 */
function embedFonts(root: Element): void {
  const style = root.ownerDocument.createElementNS(SVG_NAMESPACE, "style");
  // only the subsets the diagram's text uses: each image carries its own copy
  style.textContent = fontStylesheet(BODY_FACES, root.textContent);
  root.prepend(style);
}

const escapeAttribute = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** The `data:` address of a checked SVG's text. */
export const svgAddress = (xml: string) =>
  `data:image/svg+xml;base64,${Buffer.from(xml, "utf8").toString("base64")}`;

/** The <img> of a checked SVG, with its title as the alternative text. */
export function svgImage(svg: CheckedSvg): string {
  return `<img src="${svgAddress(svg.xml)}" alt="${escapeAttribute(svg.title)}">`;
}
