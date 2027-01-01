// The one check of a drawing before it reaches a report: a diagram's SVG, on what the drawing page
// returned, a caller's SVG block, and a cover's SVG logo. It runs in Node.js, so for a diagram it
// holds even if the page was taken over: the page runs Mermaid with JavaScript on, and its answer is
// untrusted like the source it came from. A chart takes the same limits and cost model with a
// stricter list of its own (chart.ts), since it goes into the page inline.
//
// A drawing goes into the report as an <img> with a data: address, never inline. An image runs no
// script, loads nothing and keeps its styles to itself, whatever the check misses. The check is a
// second layer, not complete filtering: it refuses what a drawing in a report never needs, and
// drawings that would cost Chromium too much to print (cost.ts).
import { JSDOM } from "jsdom";
import { bodyStylesheet } from "../fonts/embed.ts";
import { drawingCost } from "./cost.ts";
import { removeEditorParts, withoutEditorText } from "./editor.ts";
import { DRAWING_ELEMENTS } from "./elements.ts";
import { SVG_LIMITS } from "./limits.ts";
import { listRefusal } from "./lists.ts";
import { SvgRefusal } from "./refusal.ts";
import { scan } from "./scan.ts";
import { setSize } from "./size.ts";
import { withoutComments } from "./style.ts";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";

/**
 * The least longer side of a logo's image, in CSS pixels: larger than any page, so the frame bounds it
 * in its proportions. Its viewBox may be in any unit: an icon of 24 by 24 would print 6 mm high.
 */
const LOGO_SIZE = 2000;

interface DrawingProfile {
  /** Whether what drawing programs write beside the drawing is removed, not refused. */
  readonly editorParts: boolean;
  /** Whether a drawing without a viewBox takes its size from its width and height. */
  readonly sizeFromAttributes: boolean;
  /** The least longer side of the image, for a drawing that is scaled up to it. */
  readonly leastSize?: number;
}

/** Where a drawing comes from, and what differs between the sources. */
const PROFILES: Readonly<Record<"diagram" | "caller" | "logo", DrawingProfile>> = Object.freeze({
  /** Mermaid's SVG from the drawing page: Mermaid writes no comments and always a viewBox. */
  diagram: { editorParts: false, sizeFromAttributes: false },
  /** A caller's drawing, as drawing programs save it. */
  caller: { editorParts: true, sizeFromAttributes: true },
  /** A cover's logo, saved the same way: it fills the frame of the logo tokens (blocks.css). */
  logo: { editorParts: true, sizeFromAttributes: true, leastSize: LOGO_SIZE },
});

export type Profile = keyof typeof PROFILES;

/**
 * A path or shape in CSS, such as the `d` property or `clip-path: polygon()`: its vertices would
 * escape what the cost counts, and a drawing writes its paths as attributes.
 */
const CSS_PATH = /\b(?:path|polygon|shape)\(/i;
/** The attributes that take CSS with a shape: a label or an id may say "shape(s)". */
const SHAPE_ATTRIBUTES = new Set(["style", "clip-path", "offset-path", "shape-outside"]);

/**
 * CSS that could load something: a `url()` to anything but a fragment of the SVG itself, the other
 * functions that take an address, `@import`, and escapes, which could spell any of them.
 */
const LOADS = /url\((?!\s*['"]?#)|image-set\(|\bsrc\(|@import|\\/i;

/**
 * Functions that give a property a value the cost does not read as CSS. `attr()` takes it from an
 * attribute: `filter: attr(data-f type(*))` takes filters, and a mask its images. `if()` hides a
 * list inside its brackets: 200 shadow layers in `box-shadow: if(media(width > 0): ...)` took
 * 5.5 s. Chromium applies both in a style and in an attribute such as `filter`. A drawing needs
 * neither.
 */
const HIDDEN_VALUE = /\b(attr|if)\(/i;

/** Why CSS text takes a value from a function the cost does not read, or undefined. */
function hiddenValue(css: string): string | undefined {
  const name = HIDDEN_VALUE.exec(css)?.[1];
  return name === undefined ? undefined : `${name.toLowerCase()}() in CSS`;
}
/**
 * Attributes whose text is no CSS and loads nothing: a label, an id or a class may say "attr()" or
 * hold a backslash, and Mermaid writes a participant's name into `name`. CSS cannot read one back
 * into a property, since `attr()` is refused wherever CSS stands.
 */
const TEXT_ATTRIBUTE = /^(?:aria-.*|data-.*|id|class|name)$/;

/** Why an attribute is refused, or undefined when it may stay. */
function attributeRefusal(attribute: Attr): string | undefined {
  const name = attribute.localName.toLowerCase();
  if (name.startsWith("on")) return "an event handler";
  if (name === "href" && !attribute.value.trimStart().startsWith("#")) return "a link";
  // a base address would make even a reference to "#id" one to another document
  if (name === "base" && attribute.namespaceURI === XML_NAMESPACE) return "a link";
  const text = TEXT_ATTRIBUTE.test(name);
  if (!text && LOADS.test(attribute.value)) return "an attribute that loads something";
  if (SHAPE_ATTRIBUTES.has(name) && CSS_PATH.test(attribute.value)) return "a path in CSS";
  const hidden = text ? undefined : hiddenValue(attribute.value);
  return hidden ?? listRefusal(attribute.value, name);
}

/** Why an element or one of its attributes is refused, or undefined when it may stay. */
function refusal(element: Element): string | undefined {
  if (element.namespaceURI !== SVG_NAMESPACE) return "an element outside SVG";
  if (!DRAWING_ELEMENTS.has(element.localName)) {
    // the name, when it is short and plain: a reason quotes nothing else of the drawing
    const name = element.localName;
    const named = /^[a-zA-Z][\w-]{0,39}$/.test(name) ? `<${name}>, ` : "";
    return `${named}an element a drawing does not take`;
  }
  // a browser reads the style's own text only: a comment that opens and closes in elements of it
  // would hide the rules between them from this check alone
  if (element.parentElement?.localName === "style") return "an element in a style";
  const style = element.localName === "style" ? element.textContent : "";
  if (CSS_PATH.test(style)) return "a path in CSS";
  if (LOADS.test(style)) return "a style that loads something";
  // a comment reads as a space: "if(" in one is no function
  const list = hiddenValue(withoutComments(style)) ?? listRefusal(style);
  if (list !== undefined) return list;
  for (const attribute of element.attributes) {
    const reason = attributeRefusal(attribute);
    if (reason !== undefined) return reason;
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

// one window parses every drawing, each into a document of its own: a window costs about 1.3 MB
const { window } = new JSDOM("");
const parser = new window.DOMParser();
// jsdom's root for XML that is not well-formed
const PARSER_ERROR = "http://www.mozilla.org/newlayout/xml/parsererror.xml";

/** The parsed root element of `xml`, which must be an SVG root. */
function parse(xml: string): Element {
  const root = parser.parseFromString(xml, "image/svg+xml").documentElement;
  // the parser's message quotes the SVG; the reason is enough
  if (root.namespaceURI === PARSER_ERROR) throw new SvgRefusal("not well-formed XML");
  if (root.namespaceURI !== SVG_NAMESPACE || root.localName !== "svg") {
    throw new SvgRefusal("no SVG");
  }
  return root;
}

/**
 * Parses a drawing as XML, refuses what an image of a report does not take, sets its width and
 * height from its viewBox, so the image has a size of its own, and weighs what it costs to print.
 * Throws an SvgRefusal; each source turns it into its own error.
 */
export function checkDrawing(source: string, profile: Profile, limits = SVG_LIMITS): CheckedSvg {
  const { editorParts, sizeFromAttributes, leastSize } = PROFILES[profile];
  const xml = editorParts ? withoutEditorText(source) : source;
  scan(xml, limits);
  const root = parse(xml);
  if (editorParts) removeEditorParts(root);
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const refused = refusal(element);
    if (refused !== undefined) throw new SvgRefusal(refused);
  }
  // before the cost: a rule can select the root by the size the image gets here
  setSize(root, limits, { fromSize: sizeFromAttributes, leastSize });
  const cost = drawingCost(root, limits);
  embedFonts(root, xml);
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
function embedFonts(root: Element, source: string): void {
  const style = root.ownerDocument.createElementNS(SVG_NAMESPACE, "style");
  // only what the drawing's text uses: each image carries its own copy
  style.textContent = bodyStylesheet({ text: root.textContent, source });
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
