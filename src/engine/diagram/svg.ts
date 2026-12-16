// The check of a diagram's SVG before it reaches a report, and the image it becomes. It runs in
// Node.js on what the drawing page returned, so it holds even if that page was taken over: the page
// runs Mermaid with JavaScript on, and its answer is untrusted like the source it came from.
//
// The SVG goes into the report as an <img> with a data: address, never inline. An image runs no
// script, loads nothing and keeps its styles to itself, whatever the check below misses.
import { JSDOM } from "jsdom";
import { DiagramError } from "./errors.ts";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * Elements a diagram may not hold: scripts, HTML (Mermaid's HTML labels), links, which are dead in
 * an image anyway, and animation, which could change the drawing after the check.
 */
const REFUSED_ELEMENTS = new Set([
  ...["script", "foreignObject", "a", "iframe", "object", "embed"],
  ...["set", "animate", "animateMotion", "animateTransform", "discard"],
]);

/** A reference to anything but a fragment of the SVG itself, such as `url(https://...)`. */
const OUTSIDE_URL = /url\(\s*(?!['"]?#)/i;
/** A style sheet that loads another. */
const IMPORT = /@import/i;

/** Why an element or attribute is refused, or undefined when it may stay. */
function refusal(element: Element): string | undefined {
  if (element.namespaceURI !== SVG_NAMESPACE) return "an element outside SVG";
  if (REFUSED_ELEMENTS.has(element.localName)) return `<${element.localName}>`;
  if (
    element.localName === "style" &&
    (IMPORT.test(element.textContent) || OUTSIDE_URL.test(element.textContent))
  ) {
    return "a style that loads something";
  }
  for (const attribute of element.attributes) {
    const name = attribute.localName.toLowerCase();
    if (name.startsWith("on")) return "an event handler";
    if (name === "href" && !attribute.value.trimStart().startsWith("#")) return "a link";
    if (OUTSIDE_URL.test(attribute.value) || IMPORT.test(attribute.value)) {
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
  let window: JSDOM["window"];
  try {
    window = new JSDOM(xml, { contentType: "image/svg+xml" }).window;
  } catch (error) {
    throw new DiagramError(
      "diagram-content",
      {},
      { cause: new Error("not well-formed XML", { cause: error }) },
    );
  }
  const root = window.document.documentElement;
  if (root.namespaceURI !== SVG_NAMESPACE || root.localName !== "svg") {
    throw new DiagramError("diagram-content", {}, { cause: new Error("no SVG") });
  }
  for (const element of [root, ...root.querySelectorAll("*")]) {
    const refused = refusal(element);
    if (refused !== undefined) {
      throw new DiagramError("diagram-content", {}, { cause: new Error(`refused: ${refused}`) });
    }
  }
  const [, , width, height] = (root.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (width !== undefined && height !== undefined && width > 0 && height > 0) {
    root.setAttribute("width", String(Math.ceil(width)));
    root.setAttribute("height", String(Math.ceil(height)));
    // Mermaid sets a max-width for a page; an image takes its size from the attributes
    root.removeAttribute("style");
  }
  const title = root.querySelector(":scope > title")?.textContent ?? "";
  return { xml: new window.XMLSerializer().serializeToString(root), title };
}

const escapeAttribute = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

/** The <img> of a checked SVG, with its title as the alternative text. */
export function svgImage(svg: CheckedSvg): string {
  const source = `data:image/svg+xml;base64,${Buffer.from(svg.xml, "utf8").toString("base64")}`;
  return `<img src="${source}" alt="${escapeAttribute(svg.title)}">`;
}
