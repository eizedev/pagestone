// What sanitising left out of a text block, for the warning text-content-dropped (#561): counted by
// kind from DOMPurify's record of what it removed, and named nowhere, since an address or a style
// can be customer data too. A script or a client can then tell a reader that a link or an image
// went (PRODUCT.md, principle 9).
//
// It relies on two behaviours of DOMPurify: `removed` lists each element and attribute the last
// sanitize call took out, with HTML element names upper case and SVG ones lower case; and the
// elements the HTML parser puts into `head`, such as a `style` before any text, go unrecorded, so
// the caller counts those (sanitise.ts). test/engine/text/dropped.test.ts pins both.
import type { RemovedAttribute, RemovedElement } from "dompurify";
import { warning, type RenderWarning } from "../warnings.ts";

/** What sanitising left out of a fragment, by kind. Counts only, never a value or a name. */
export interface Dropped {
  /** Link addresses a PDF does not hold (pdf/mailto.ts); the link's text stays. */
  readonly links: number;
  /** Images and drawings: `img`, `svg`, and the images of a Markdown text. */
  readonly images: number;
  /** Other elements, such as `form`, `iframe`, `script` or `style`; the text of some stays. */
  readonly elements: number;
  /** Other attributes, such as `style`, `class` or an event handler. */
  readonly attributes: number;
}

/** Elements that print a picture, as DOMPurify names them: HTML ones upper case, SVG lower. */
const IMAGES: ReadonlySet<string> = new Set(["IMG", "svg"]);

/**
 * What DOMPurify records as removed that counts as nothing of its own: its own wrapper, comments,
 * and the parts of a `picture` around its `img`, which counts as the image.
 */
const NOT_COUNTED: ReadonlySet<string> = new Set([
  ...["BODY", "HEAD", "HTML", "#comment"],
  ...["PICTURE", "SOURCE"],
]);

/**
 * What a sanitize call left out, from DOMPurify's record of it, with the elements the parser put
 * into `head`, which DOMPurify drops without recording them.
 */
export function droppedOf(
  removed: readonly (RemovedElement | RemovedAttribute)[],
  headElements: number,
): Dropped {
  const dropped = { links: 0, images: 0, elements: headElements, attributes: 0 };
  for (const item of removed) {
    if ("attribute" in item) {
      if (item.attribute?.name === "href") dropped.links += 1;
      else dropped.attributes += 1;
    } else if (IMAGES.has(item.element.nodeName)) dropped.images += 1;
    else if (!NOT_COUNTED.has(item.element.nodeName)) dropped.elements += 1;
  }
  return dropped;
}

/** "1 image", "2 images". */
const counted = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

/** The warning text-content-dropped at the block's `content`, or undefined for nothing dropped. */
export function droppedWarning(dropped: Dropped): RenderWarning | undefined {
  const parts = [
    dropped.links > 0 && counted(dropped.links, "link address", "link addresses"),
    dropped.images > 0 && counted(dropped.images, "image", "images"),
    dropped.elements > 0 && counted(dropped.elements, "element", "elements"),
    dropped.attributes > 0 && counted(dropped.attributes, "attribute", "attributes"),
  ].filter((part) => part !== false);
  const last = parts.pop();
  if (last === undefined) return undefined;
  const list = parts.length === 0 ? last : `${parts.join(", ")} and ${last}`;
  return warning(
    "text-content-dropped",
    `The text left out ${list} that a report does not print; the rest of it prints.`,
    "/content",
  );
}
