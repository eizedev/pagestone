// The one sanitising path for text: every HTML fragment and every Markdown text's HTML passes
// DOMPurify against the allowlist below. It is a defence of its own, not a replacement for the
// print page's sandbox (AGENTS.md, rendering rules): the print page runs without JavaScript and
// loads nothing but `data:` URLs, whatever this lets through.
//
// DOMPurify runs on a jsdom window (../purifier.ts). It is used string in,
// string out, with one frozen configuration and one hook (the engine's ids), and no IN_PLACE,
// RETURN_DOM or custom elements.
import type { Config } from "dompurify";
import { parse, serialize, type DefaultTreeAdapterTypes } from "parse5";
import { ENGINE_ID_PREFIX } from "../html/html.ts";
import { createPurifier } from "../purifier.ts";
import { TextLimitError, utf8Bytes, type TextLimits } from "./limits.ts";

/**
 * The elements text may use: structure, emphasis, lists, quotes, code and tables. Everything else
 * goes, with its content kept as text, except the content of elements such as `script` and `style`.
 * Left out on purpose: images and SVG (they come as image blocks, with their own limits), MathML,
 * forms, frames, media, `style`, `link`, `meta` and `base`.
 */
const ALLOWED_TAGS = [
  ...["p", "br", "hr", "div", "span", "h1", "h2", "h3", "h4", "h5", "h6"],
  ...["a", "strong", "b", "em", "i", "u", "s", "del", "ins", "mark", "small", "sub", "sup"],
  ...["abbr", "cite", "dfn", "q", "time", "code", "kbd", "samp", "var", "pre", "blockquote"],
  ...["ul", "ol", "li", "dl", "dt", "dd", "figure", "figcaption"],
  ...["table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "th", "td"],
];

/**
 * Attributes that are no address. DOMPurify checks every other allowed attribute against the link
 * rule below, so each of these is named here as well.
 */
const PLAIN_ATTRIBUTES = [
  ...["id", "title", "lang", "dir", "datetime"],
  ...["align", "colspan", "rowspan", "scope", "span", "start", "reversed", "type"],
];

/**
 * The allowed attributes. `href` is the only address. Neither `style` nor `class` is allowed: text
 * takes the report's design and cannot load anything or pick up a template's classes. `id`
 * stays, so a link to `#name` can reach it; DOMPurify drops an id that would shadow a property of
 * the document, and the hook below one that starts as the engine's own ids do.
 */
const ALLOWED_ATTR = ["href", ...PLAIN_ATTRIBUTES];

/** Links in a PDF use `https`, `mailto` or a fragment (AGENTS.md); any other `href` is dropped. */
const ALLOWED_URI_REGEXP = /^(?:https:|mailto:|#)/i;

const CONFIG: Readonly<Config> = Object.freeze({
  ALLOWED_TAGS,
  ALLOWED_ATTR,
  ADD_URI_SAFE_ATTR: PLAIN_ATTRIBUTES,
  ALLOWED_URI_REGEXP,
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
});

// one instance for every call
const purifier = createPurifier();
purifier.addHook("uponSanitizeAttribute", (_node, event) => {
  if (event.attrName === "id" && event.attrValue.startsWith(ENGINE_ID_PREFIX))
    event.keepAttr = false;
});

/** The limits the sanitiser checks. */
type TreeLimits = Pick<TextLimits, "nestingDepth" | "outputBytes" | "tableCells">;

/** Elements that print as a table cell, counted against `tableCells` and the print budget. */
const CELLS: ReadonlySet<string> = new Set(["td", "th"]);

/**
 * The text elements an element counts: none for a cell or a row with cells, which count as table
 * cells, so a text table keeps the reach of `tableCells`; one for any other element, a row without
 * cells included, which Chromium lays out as well.
 */
function elementsOf(element: DefaultTreeAdapterTypes.Element): number {
  if (CELLS.has(element.tagName)) return 0;
  if (element.tagName !== "tr") return 1;
  return element.childNodes.some((child) => "tagName" in child && CELLS.has(child.tagName)) ? 0 : 1;
}

/**
 * The span of a cell's `colspan` or `rowspan` as the HTML table model reads it: a number at the
 * start of the value, 1 when there is none, capped at the model's own maximum. A `rowspan` of 0
 * reaches to the end of its row group, so it counts as the maximum.
 */
function span(element: DefaultTreeAdapterTypes.Element, name: string, max: number): number {
  const value = element.attrs.find((attribute) => attribute.name === name)?.value;
  const parsed = Number.parseInt(value?.trim() ?? "", 10);
  if (Number.isNaN(parsed) || parsed < 0) return 1;
  if (parsed === 0) return name === "rowspan" ? max : 1;
  return Math.min(parsed, max);
}

/**
 * The table cells an element prints: the slots of the table it fills, so a cell that spans many
 * columns or rows counts each of them.
 */
const cellsOf = (element: DefaultTreeAdapterTypes.Element): number =>
  CELLS.has(element.tagName) ? span(element, "colspan", 1000) * span(element, "rowspan", 65534) : 0;

/**
 * Throws when an HTML fragment is over a limit as the tree DOMPurify will build from it, before
 * jsdom builds it: elements nested deeper than `nestingDepth` (`template` content included), more
 * table cells than `tableCells` (a spanning cell counts each slot it fills), or a tree larger than
 * `outputBytes` as HTML. A parser repeats formatting elements left open, so the tree can be much
 * larger than the source. It parses as DOMPurify's parser does: a whole document with scripting
 * off, so `noscript` content counts as elements. Returns the table cells and the elements it counted: at least as many as the sanitised
 * fragment has, since the sanitiser only removes.
 */
function checkTree(html: string, limits: TreeLimits): Counted & { headElements: number } {
  type Node = DefaultTreeAdapterTypes.ChildNode;
  const document = parse(html, { scriptingEnabled: false });
  // `html` is depth 0, `head` and `body` depth 0 too, the fragment's own elements start at 1
  const pending: { node: Node; depth: number }[] = document.childNodes
    .flatMap((node) => ("childNodes" in node ? node.childNodes : []))
    .map((node) => ({ node, depth: 0 }));
  // what the parser puts into `head`, such as a `style` or `script` before any text, is dropped
  const head = pending.find(({ node }) => "tagName" in node && node.tagName === "head")?.node;
  const inHead = head && "childNodes" in head ? head.childNodes.filter((n) => "tagName" in n) : [];
  let cells = 0;
  let elements = 0;
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { node, depth } = next;
    if (!("tagName" in node)) continue;
    // `head` and `body` are the parser's, not the fragment's
    if (depth > 0) elements += elementsOf(node);
    if (depth > limits.nestingDepth) {
      throw new TextLimitError("text-nesting-too-deep", limits.nestingDepth);
    }
    cells += cellsOf(node);
    if (cells > limits.tableCells) {
      throw new TextLimitError("text-table-too-large", limits.tableCells);
    }
    const children = [...node.childNodes, ...("content" in node ? node.content.childNodes : [])];
    for (const child of children) pending.push({ node: child, depth: depth + 1 });
  }
  if (utf8Bytes(serialize(document)) > limits.outputBytes) {
    throw new TextLimitError("text-output-too-large", limits.outputBytes);
  }
  return { tableCells: cells, elements, headElements: inHead.length };
}

/** What checkTree counted in a fragment before sanitising. */
interface Counted {
  /** The table cells, each slot a spanning cell fills. */
  readonly tableCells: number;
  /** The elements of the fragment at every depth, but for the cells of its tables and their rows. */
  readonly elements: number;
}

/**
 * What sanitising left out of a fragment, by kind, for the warning text-content-dropped. Counts
 * only: never a value, an address or a name from the text.
 */
export interface Dropped {
  /** Link addresses outside `https`, `mailto` and `#`; the link's text stays. */
  readonly links: number;
  /** Images and drawings: `img`, `svg`, `picture`, and the images of a Markdown text. */
  readonly images: number;
  /** Other elements, such as `form`, `iframe`, `script` or `style`; the text of some stays. */
  readonly elements: number;
  /** Other attributes, such as `style`, `class` or an event handler. */
  readonly attributes: number;
}

/** A sanitised fragment, with what it prints as checkTree counted it, and what it left out. */
export interface Sanitised extends Counted {
  readonly html: string;
  readonly dropped: Dropped;
}

/** Elements that print a picture, as DOMPurify names them: HTML ones upper case, SVG lower. */
const IMAGES: ReadonlySet<string> = new Set(["IMG", "PICTURE", "svg"]);

/** What DOMPurify records as removed that is no content: its own wrapper, and comments. */
const NOT_CONTENT: ReadonlySet<string> = new Set(["BODY", "HEAD", "HTML", "#comment"]);

/**
 * What the last sanitize call left out, from DOMPurify's record of it (`removed`), with the
 * elements the parser put into `head`, which DOMPurify drops without recording them.
 */
function droppedOf(headElements: number): Dropped {
  const dropped = { links: 0, images: 0, elements: headElements, attributes: 0 };
  for (const item of purifier.removed) {
    if ("attribute" in item) {
      if (item.attribute?.name === "href") dropped.links += 1;
      else dropped.attributes += 1;
    } else if (IMAGES.has(item.element.nodeName)) dropped.images += 1;
    else if (!NOT_CONTENT.has(item.element.nodeName)) dropped.elements += 1;
  }
  return dropped;
}

/**
 * The sanitised form of an HTML fragment: only the allowed elements and attributes, links only
 * to `https`, `mailto` or a fragment, and what it left out. Throws a TextLimitError over the
 * nesting, table cell or output limit.
 *
 * The result is a value for a template, never template source: a `{{ }}` in it is printed as it
 * is, so DOMPurify's SAFE_FOR_TEMPLATES is not needed here.
 */
export function sanitiseHtml(html: string, limits: TreeLimits): Sanitised {
  const { headElements, ...counted } = checkTree(html, limits);
  const clean = purifier.sanitize(html, CONFIG);
  return { html: clean, ...counted, dropped: droppedOf(headElements) };
}
