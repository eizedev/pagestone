// The one check of a drawing before it reaches a report: a diagram's SVG, on what the drawing page
// returned, and a caller's SVG block. It runs in Node.js, so for a diagram it holds even if the
// page was taken over: the page runs Mermaid with JavaScript on, and its answer is untrusted like
// the source it came from. A chart takes the same limits and cost model with a stricter list of
// its own (chart.ts), since it goes into the page inline.
//
// A drawing goes into the report as an <img> with a data: address, never inline. An image runs no
// script, loads nothing and keeps its styles to itself, whatever the check misses. The check is a
// second layer, not complete filtering: it refuses what a drawing in a report never needs, and
// drawings that would cost Chromium too much to print (cost.ts).
import { JSDOM } from "jsdom";
import { BODY_FACES, fontStylesheet } from "../fonts/embed.ts";
import { drawingCost } from "./cost.ts";
import { removeEditorParts, withoutEditorText } from "./editor.ts";
import { DRAWING_ELEMENTS } from "./elements.ts";
import { SVG_LIMITS } from "./limits.ts";
import { SvgRefusal } from "./refusal.ts";
import { scan } from "./scan.ts";
import { setSize } from "./size.ts";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** Where a drawing comes from, and what differs between the sources. */
const PROFILES = Object.freeze({
  /** Mermaid's SVG from the drawing page: Mermaid writes no comments and always a viewBox. */
  diagram: { editorParts: false, sizeFromAttributes: false },
  /** A caller's drawing, as drawing programs save it. */
  caller: { editorParts: true, sizeFromAttributes: true },
});

export type Profile = keyof typeof PROFILES;

/**
 * A path or shape in CSS, such as the `d` property or `clip-path: polygon()`: its vertices would
 * escape what the cost counts, and a drawing writes its paths as attributes.
 */
const CSS_PATH = /\b(?:path|polygon|shape)\(/i;

/**
 * CSS that could load something: a `url()` to anything but a fragment of the SVG itself, the other
 * functions that take an address, `@import`, and escapes, which could spell any of them.
 */
const LOADS = /url\((?!\s*['"]?#)|image-set\(|\bsrc\(|@import|\\/i;

/**
 * The most entries of a dash array or of a list of shadows. Such a list is drawn again wherever
 * its element is drawn and inherited, which the cost does not follow for CSS; drawings use a few.
 */
const MOST_LIST_ENTRIES = 64;
/** A list property, or a custom property, which could hold a list for one. */
const LIST_PROPERTY = /(stroke-dasharray|text-shadow|--[\w-]*)\s*:([^;}]*)/gi;
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)/g;

/**
 * The entries of a dash array (its numbers), of a list of shadows (its commas outside functions,
 * such as rgba()) or, for a custom property, whichever is more.
 */
function entriesOf(property: string, value: string): number {
  const name = property.toLowerCase();
  const numbers = name === "text-shadow" ? 0 : (value.match(NUMBER)?.length ?? 0);
  const shadows =
    name === "stroke-dasharray" ? 0 : value.replace(/\([^)]*\)/g, "").split(",").length;
  return Math.max(numbers, shadows);
}

/** Whether CSS text, or a presentation attribute `name`, holds a list longer than drawings use. */
function longList(text: string, name = ""): boolean {
  if (name === "stroke-dasharray") return entriesOf(name, text) > MOST_LIST_ENTRIES;
  // Chromium reads a comment as a space, also between a name and its colon, and to the end
  const css = text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ");
  for (const [, property = "", value = ""] of css.matchAll(LIST_PROPERTY)) {
    if (entriesOf(property, value) > MOST_LIST_ENTRIES) return true;
  }
  return false;
}

/** Why an element or one of its attributes is refused, or undefined when it may stay. */
function refusal(element: Element): string | undefined {
  if (element.namespaceURI !== SVG_NAMESPACE) return "an element outside SVG";
  if (!DRAWING_ELEMENTS.has(element.localName)) {
    // the name, when it is short and plain: a reason quotes nothing else of the drawing
    const name = element.localName;
    return /^[a-zA-Z][\w-]{0,39}$/.test(name) ? `<${name}>` : "an element a drawing does not take";
  }
  const style = element.localName === "style" ? element.textContent : "";
  if (CSS_PATH.test(style)) return "a path in CSS";
  if (LOADS.test(style)) return "a style that loads something";
  if (longList(style)) return "a dash array or shadow list longer than drawings use";
  for (const attribute of element.attributes) {
    const name = attribute.localName.toLowerCase();
    if (name.startsWith("on")) return "an event handler";
    if (name === "href" && !attribute.value.trimStart().startsWith("#")) return "a link";
    if (LOADS.test(attribute.value)) return "an attribute that loads something";
    // as a style or a presentation attribute, such as clip-path
    if (CSS_PATH.test(attribute.value)) return "a path in CSS";
    if (longList(attribute.value, name))
      return "a dash array or shadow list longer than drawings use";
  }
  return undefined;
}

/** A drawing, checked and sized, with its title, its drawing cost and the text of its SVG. */
export interface CheckedSvg {
  readonly xml: string;
  /** The SVG's own title: Mermaid writes the diagram's `accTitle` there. */
  readonly title: string;
  /** What it costs to print, in the unit of DRAWING_COST (limits.ts). */
  readonly cost: number;
}

/** The parsed root element of `xml`, which must be an SVG root. */
function parse(xml: string): { root: Element; window: JSDOM["window"] } {
  let window: JSDOM["window"];
  try {
    window = new JSDOM(xml, { contentType: "image/svg+xml" }).window;
  } catch {
    // the parser's message quotes the SVG; the reason is enough
    throw new SvgRefusal("not well-formed XML");
  }
  const root = window.document.documentElement;
  if (root.namespaceURI !== SVG_NAMESPACE || root.localName !== "svg") {
    throw new SvgRefusal("no SVG");
  }
  return { root, window };
}

/**
 * Parses a drawing as XML, refuses what an image of a report does not take, weighs what it costs
 * to print, and sets its width and height from its viewBox, so the image has a size of its own.
 * Throws an SvgRefusal; each source turns it into its own error.
 */
export function checkDrawing(source: string, profile: Profile, limits = SVG_LIMITS): CheckedSvg {
  const { editorParts, sizeFromAttributes } = PROFILES[profile];
  const xml = editorParts ? withoutEditorText(source) : source;
  scan(xml, limits);
  const { root, window } = parse(xml);
  if (editorParts) removeEditorParts(root);
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const refused = refusal(element);
    if (refused !== undefined) throw new SvgRefusal(refused);
  }
  const cost = drawingCost(root, limits);
  setSize(root, limits, sizeFromAttributes);
  embedFonts(root);
  const title = root.querySelector(":scope > title")?.textContent ?? "";
  try {
    return { xml: new window.XMLSerializer().serializeToString(root), title, cost };
  } catch {
    throw new SvgRefusal("not serialisable as XML");
  }
}

/**
 * Gives the image the body font it was measured in, after the check: an image sees none of the
 * report's fonts, so without its own it would print in whatever font the machine has.
 */
function embedFonts(root: Element): void {
  const style = root.ownerDocument.createElementNS(SVG_NAMESPACE, "style");
  // only the subsets the drawing's text uses: each image carries its own copy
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
