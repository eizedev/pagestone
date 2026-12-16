// The one sanitising path for text: every HTML fragment and every Markdown text's HTML passes
// DOMPurify against the allowlist below. It is a defence of its own, not a replacement for the
// print page's sandbox (AGENTS.md, rendering rules): the print page runs without JavaScript and
// loads nothing but `data:` URLs, whatever this lets through.
//
// DOMPurify runs on a jsdom window, as DOMPurify recommends for Node.js. It is used string in,
// string out, with one frozen configuration and no hooks, IN_PLACE, RETURN_DOM or custom elements.
import createDOMPurify, { type Config } from "dompurify";
import { JSDOM } from "jsdom";
import { parse, serialize, type DefaultTreeAdapterTypes } from "parse5";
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
 * takes the operator's design and cannot load anything or pick up a template's classes. `id`
 * stays, so a link to `#name` can reach it; DOMPurify drops an id that would shadow a property of
 * the document.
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

// one window for every call: jsdom runs no scripts and loads no resources unless told to
const purifier = createDOMPurify(new JSDOM("").window);
// without the DOM features it needs, DOMPurify returns its input unchanged: refuse to start instead
if (!purifier.isSupported) throw new Error("DOMPurify does not support this jsdom window");

/**
 * Throws when an HTML fragment is over a limit as the tree DOMPurify will build from it, before
 * jsdom builds it: elements nested deeper than `nestingDepth` (`template` content included), or a
 * tree larger than `outputBytes` as HTML. A parser repeats formatting elements left open, so the
 * tree can be much larger than the source. It parses as DOMPurify's parser does: a whole document
 * with scripting off, so `noscript` content counts as elements.
 */
function checkTree(html: string, limits: Pick<TextLimits, "nestingDepth" | "outputBytes">): void {
  type Node = DefaultTreeAdapterTypes.ChildNode;
  const document = parse(html, { scriptingEnabled: false });
  // `html` is depth 0, `head` and `body` depth 0 too, the fragment's own elements start at 1
  const pending: { node: Node; depth: number }[] = document.childNodes
    .flatMap((node) => ("childNodes" in node ? node.childNodes : []))
    .map((node) => ({ node, depth: 0 }));
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { node, depth } = next;
    if (!("tagName" in node)) continue;
    if (depth > limits.nestingDepth) {
      throw new TextLimitError("text-nesting-too-deep", limits.nestingDepth);
    }
    const children = [...node.childNodes, ...("content" in node ? node.content.childNodes : [])];
    for (const child of children) pending.push({ node: child, depth: depth + 1 });
  }
  if (utf8Bytes(serialize(document)) > limits.outputBytes) {
    throw new TextLimitError("text-output-too-large", limits.outputBytes);
  }
}

/**
 * The sanitised form of an HTML fragment: only the allowed elements and attributes, links only
 * to `https`, `mailto` or a fragment. Throws a TextLimitError over the nesting or output limit.
 *
 * The result is a value for a template, never template source: a `{{ }}` in it is printed as it
 * is, so DOMPurify's SAFE_FOR_TEMPLATES is not needed here.
 */
export function sanitiseHtml(
  html: string,
  limits: Pick<TextLimits, "nestingDepth" | "outputBytes">,
): string {
  checkTree(html, limits);
  return purifier.sanitize(html, CONFIG);
}
