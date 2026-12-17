// What drawing programs write beside the drawing, which a caller's drawing loses before the check:
// the XML declaration, comments, a DOCTYPE that only names the SVG DTD, CDATA sections, the
// metadata block, and the elements and attributes of the programs' own namespaces, such as
// Inkscape's editor settings and path effects. Chromium draws none of them. The check then
// checks whatever remains, so a cut that takes too little or too much lets nothing by. A
// diagram's SVG keeps all of them, and the check refuses them: Mermaid writes none.
import { escapeHtml } from "../html/html.ts";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * The XML declaration and a DOCTYPE that only names the SVG DTD, at the start. A DOCTYPE with an
 * internal subset, which could define entities, stays and is refused.
 */
const HEAD =
  /^\uFEFF?\s*(?:<\?xml\s[^>]*\?>)?\s*(?:<!DOCTYPE\s+svg(?:\s+PUBLIC\s+"[^"[\]]*"\s+"[^"[\]]*")?\s*>)?/;

/** `svg` without each part from `open` to the end `close` finds; each search goes on from the last. */
function cut(svg: string, open: string, close: (svg: string, from: number) => number): string {
  let kept = "";
  let from = 0;
  for (let at = svg.indexOf(open, from); at !== -1; at = svg.indexOf(open, from)) {
    const end = close(svg, at + open.length);
    if (end === -1) break; // left in place: the check refuses what is not well-formed
    kept += svg.slice(from, at);
    from = end;
  }
  return kept + svg.slice(from);
}

/** CDATA sections as the text they hold, escaped, which the parser reads as the same text. */
function withoutCdata(svg: string): string {
  let kept = "";
  let from = 0;
  for (let at = svg.indexOf("<![CDATA[", from); at !== -1; at = svg.indexOf("<![CDATA[", from)) {
    const end = svg.indexOf("]]>", at + 9);
    if (end === -1) break; // left in place, and refused
    kept += svg.slice(from, at) + escapeHtml(svg.slice(at + 9, end));
    from = end + 3;
  }
  return kept + svg.slice(from);
}

/**
 * The text of a drawing without its declaration, DOCTYPE, comments (in XML, also those inside a
 * <style>, as the parser would drop them) and CDATA sections, which the parser would not let
 * through the bounds of scan.ts.
 */
export function withoutEditorText(svg: string): string {
  const comments = cut(withoutCdata(svg), "<!--", (text, from) => {
    const end = text.indexOf("-->", from);
    return end === -1 ? -1 : end + 3;
  });
  return comments.replace(HEAD, "");
}

/** The namespaces of drawing programs' own elements, which hold settings and no drawing. */
const EDITOR_NAMESPACES = new Set([
  "http://www.inkscape.org/namespaces/inkscape",
  "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd",
]);

/**
 * Attributes Chromium reads: those without a namespace, `xlink:href`, and `xml:space` and
 * `xml:lang`. Any other, such as a drawing program's labels, draws nothing.
 */
function isRead(attribute: Attr): boolean {
  if (attribute.namespaceURI === null) return true;
  if (attribute.namespaceURI === "http://www.w3.org/1999/xlink")
    return attribute.localName === "href";
  if (attribute.namespaceURI === "http://www.w3.org/2000/xmlns/") return true;
  return attribute.name === "xml:space" || attribute.name === "xml:lang";
}

/**
 * Removes from the parsed drawing under `root` what Chromium does not draw: the metadata block,
 * the elements of the drawing programs' namespaces with all they hold, and the attributes it does
 * not read.
 */
export function removeEditorParts(root: Element): void {
  for (const element of [...root.querySelectorAll("*")]) {
    const metadata = element.namespaceURI === SVG_NAMESPACE && element.localName === "metadata";
    if (metadata || EDITOR_NAMESPACES.has(element.namespaceURI ?? "")) element.remove();
  }
  for (const element of [root, ...root.querySelectorAll("*")]) {
    for (const attribute of [...element.attributes]) {
      if (!isRead(attribute)) element.removeAttributeNode(attribute);
    }
  }
}
