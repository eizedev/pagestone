// How the check reads CSS: a style attribute as its declarations, and a <style> element as its
// rules. Escapes are refused before (check.ts), so a name is always spelt as written. Where the
// reading could differ from Chromium's, it reads more, never less: what it cannot place counts for
// every element (references.ts).
import { dashDensity, dashEntries } from "./dashes.ts";
import { SvgRefusal } from "./refusal.ts";

/** References: `url(#id)` in any case, quoted or not; `#id` in an `href` is read separately. */
const URL_REFERENCE = /url\(\s*(['"]?)#([^'"()\s]*)(\1\s*\))?/gi;

/**
 * The ids `text` references with url(), each as often as it is named. A reference read only in
 * part is refused: Chromium could read it further, to another element, such as a quoted id with a
 * space, or one a `;` cuts off where the check splits declarations.
 */
export function referencedIds(text: string): string[] {
  const ids: string[] = [];
  for (const [, , id = "", end] of text.matchAll(URL_REFERENCE)) {
    if (end === undefined) throw new SvgRefusal("a reference the check cannot read");
    ids.push(id);
  }
  return ids;
}

/** CSS filter functions: each is a filter of its own that Chromium draws as a picture. */
const FILTER_FUNCTION =
  /\b(?:blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia)\s*\(/gi;
/** Images that a CSS mask can be made of without an address. */
const MASK_IMAGE =
  /\b(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(|-webkit-gradient\s*\(|\b(?:cross-fade|image|element|var)\s*\(/gi;
/** What a value draws as a picture, or references, wherever it applies. */
const DRAWS = new RegExp(`${FILTER_FUNCTION.source}|${MASK_IMAGE.source}|url\\(`, "i");
/** A property that blends an element with what lies below it, drawn as a picture of its own. */
const BLEND_PROPERTY = /^(?:-webkit-)?mix-blend-mode$/;
/** A value of it that blends nothing. */
const NO_BLEND = /^\s*(?:normal|initial|unset)\s*(?:!\s*important\s*)?$/i;
/** The properties that set a shape in CSS, which the length of its stroke would follow. */
const SHAPES = "x|y|width|height|r|rx|ry|cx|cy";
/** The properties that paint shadows on a CSS box, and those that paint images on it. */
const BOX_SHADOWS = "(?:-webkit-)?box-shadow";
const BOX_IMAGES =
  "(?:background(?:-image)?|(?:-webkit-)?border-image(?:-source)?|-webkit-mask-box-image(?:-source)?)";
const SHAPE_PROPERTY = new RegExp(`^(?:${SHAPES})$`);
const SHAPE_DECLARATION = new RegExp(`(?<![\\w-])(?:${SHAPES})\\s*:`, "gi");
/** The same properties, a dash array, a vector effect, a blend mode and a shadow, in CSS text. */
const STROKED = new RegExp(
  `(?<![\\w-])(?:${SHAPES}|stroke-dasharray|vector-effect|(?:-webkit-)?mix-blend-mode|${BOX_SHADOWS})\\s*:`,
  "i",
);
/** A vector effect that changes nothing; any other makes a stroke's dashes follow the page. */
const NO_EFFECT = /^\s*(?:none|initial|unset)\s*(?:!\s*important\s*)?$/i;

/**
 * Whether CSS could draw more or take what its parent draws: a rule without any of it adds nothing.
 * A dash array, a blend mode and a shape count too: they change what the stroke or the element costs.
 */
export const mayDraw = (css: string) =>
  DRAWS.test(css) || STROKED.test(css) || /\binherit\b/i.test(css);
const FILTER_PROPERTY = /^(?:-webkit-)?filter$/;
const MASK_PROPERTY = /^(?:-webkit-)?mask(?:-|$)/;

/**
 * What a piece of CSS makes Chromium draw as a picture of its own, each time it applies, and what
 * changes the cost of its stroke.
 */
export interface Pictures {
  filters: number;
  masks: number;
  /** Blend modes: Chromium draws a blended element as a picture, about as costly as a filter. */
  blends: number;
  /** The densest dash array, in dashes per unit of length (dashes.ts). */
  dashes: number;
  /** The longest dash array, in entries: Chromium reads all of them for each dashed stroke. */
  dashLength: number;
  /** Shapes set in CSS, such as a width: the check cannot know the length of such a stroke. */
  shapes: number;
  /** Vector effects, such as a non-scaling stroke, which dashes it at its size on the page. */
  unscaled: number;
  /**
   * Shadows and images of a CSS box, such as `box-shadow` or a gradient in `background`: only the
   * root of the drawing has a box Chromium paints them on.
   */
  boxLayers: number;
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

const BOX_SHADOW = new RegExp(`^${BOX_SHADOWS}$`);
const BOX_IMAGE = new RegExp(`^${BOX_IMAGES}$`);
/** A declaration of a box property in CSS text, with its value. */
const BOX_DECLARATION = new RegExp(`(?<![\\w-])(${BOX_SHADOWS}|${BOX_IMAGES})\\s*:([^;}]*)`, "gi");

/** The layers of a shadow list: its commas outside brackets, as in `rgba(0, 0, 0, 0.2)`, split them. */
function shadowLayers(value: string): number {
  if (NO_EFFECT.test(value) || value.trim() === "") return 0;
  // a custom property could hold any number of layers, and a shadow list in one draws nothing else
  if (/\bvar\s*\(/i.test(value)) throw new SvgRefusal("a shadow from a custom property");
  let [depth, layers] = [0, 1];
  for (const char of value) {
    if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === "," && depth === 0) layers += 1;
  }
  return layers;
}

/** The shadows and images a box property paints on the root's box. */
function boxLayersOf(property: string, value: string): number {
  if (BOX_SHADOW.test(property)) return shadowLayers(value);
  return BOX_IMAGE.test(property) ? count(value, MASK_IMAGE) : 0;
}

/** `more` added to `total`. */
export function addPictures(total: Pictures, more: Pictures): void {
  total.filters += more.filters;
  total.masks += more.masks;
  total.blends += more.blends;
  total.dashes = Math.max(total.dashes, more.dashes);
  total.dashLength = Math.max(total.dashLength, more.dashLength);
  total.shapes += more.shapes;
  total.unscaled += more.unscaled;
  total.boxLayers += more.boxLayers;
}

export const noPictures = (): Pictures => ({
  filters: 0,
  masks: 0,
  blends: 0,
  dashes: 0,
  dashLength: 0,
  shapes: 0,
  unscaled: 0,
  boxLayers: 0,
});

/**
 * The pictures of one declaration: each filter function, and a `var()` as one more, since its
 * value is read where it is defined. A declaration that inherits its filter or mask from the
 * parent would apply the parent's to an element the count does not see, so it is refused.
 */
export function picturesOf(property: string, value: string): Pictures {
  if (property.startsWith("--") && DRAWS.test(value)) {
    // its value is drawn wherever var() takes it, which the count does not follow
    throw new SvgRefusal("a custom property that draws");
  }
  const filter = FILTER_PROPERTY.test(property);
  const mask = MASK_PROPERTY.test(property);
  const inherits = /\binherit\b/i.test(value);
  if (inherits && (filter || mask || property === "all")) {
    throw new SvgRefusal("a filter or mask that inherits");
  }
  return {
    filters: filter ? count(value, FILTER_FUNCTION) + count(value, /\bvar\s*\(/gi) : 0,
    masks: mask ? count(value, MASK_IMAGE) : 0,
    blends: BLEND_PROPERTY.test(property) && !NO_BLEND.test(value) ? 1 : 0,
    dashes: property === "stroke-dasharray" ? dashDensity(value) : 0,
    dashLength: property === "stroke-dasharray" ? dashEntries(value).length : 0,
    shapes: SHAPE_PROPERTY.test(property) ? 1 : 0,
    unscaled: property === "vector-effect" && !NO_EFFECT.test(value) ? 1 : 0,
    boxLayers: boxLayersOf(property, value),
  };
}

/**
 * A custom property of a stylesheet, which draws nothing itself: one that holds what draws (a filter
 * function, a mask image, a url(), or var() of another) is refused, as in a style attribute, since
 * whatever takes it with var(), once or many times, is counted as one.
 */
export function checkCustom(value: string): void {
  if (DRAWS.test(value)) throw new SvgRefusal("a custom property that draws");
}

/**
 * The declarations of CSS text, split at ";", "{" and "}" outside strings and brackets, as CSS
 * splits them: a bracket may hold a ";" that ends nothing. One pass over the text.
 */
function piecesOf(css: string): string[] {
  const pieces: string[] = [];
  let piece = "";
  let depth = 0;
  for (let at = 0; at < css.length;) {
    const { end, text } = partAt(css, at);
    at = end;
    if (text === "(" || text === "[") depth += 1;
    else if ((text === ")" || text === "]") && depth > 0) depth -= 1;
    else if (depth === 0 && (text === ";" || text === "{" || text === "}")) {
      pieces.push(piece);
      piece = "";
      continue;
    }
    piece += text;
  }
  pieces.push(piece);
  return pieces;
}

/** Whether CSS text defines a custom property, or a registered one's initial value, that draws. */
const customDraws = (text: string) =>
  piecesOf(text).some((piece) => /^\s*(?:--|initial-value\b)/i.test(piece) && DRAWS.test(piece));

/**
 * The pictures of CSS that is not read declaration by declaration: every filter function in it,
 * and every image a mask could be made of when it names a mask.
 */
export function picturesIn(css: string): Pictures {
  // a comment reads as a space, also between a property and its colon
  const text = withoutComments(css);
  if (/\binherit\b/i.test(text) && /\b(?:filter|mask|all)\b/i.test(text)) {
    throw new SvgRefusal("a filter or mask that inherits");
  }
  if (customDraws(text)) throw new SvgRefusal("a custom property that draws");
  const named = /\bfilter\b/i.test(text) ? count(text, /\bvar\s*\(/gi) : 0;
  const dashArrays = [...text.matchAll(/(?<![\w-])stroke-dasharray\s*:([^;}]*)/gi)];
  return {
    filters: count(text, FILTER_FUNCTION) + named,
    masks: /mask/i.test(text) ? count(text, MASK_IMAGE) : 0,
    // every blend mode named, whatever its value: the text is not read declaration by declaration
    blends: count(text, /(?<![\w-])(?:-webkit-)?mix-blend-mode\s*:/gi),
    dashes: dashArrays.reduce(
      (densest, [, value = ""]) => Math.max(densest, dashDensity(value)),
      0,
    ),
    dashLength: dashArrays.reduce(
      (longest, [, value = ""]) => Math.max(longest, dashEntries(value).length),
      0,
    ),
    shapes: count(text, SHAPE_DECLARATION),
    // every vector effect named but none: the text is not read declaration by declaration
    unscaled: count(text, /(?<![\w-])vector-effect\s*:(?!\s*none\b)/gi),
    boxLayers: [...text.matchAll(BOX_DECLARATION)].reduce(
      (layers, [, property = "", value = ""]) =>
        layers + boxLayersOf(property.toLowerCase(), value),
      0,
    ),
  };
}

/** The pictures of a style attribute, whose declarations `declarations` reads. */
export function picturesOfStyle(list: string): Pictures {
  // a declaration a comment or a rule hides is counted in the text: it can neither reference nor
  // inherit (declarations below)
  if (/[{}@]|\/\*/.test(list)) return picturesIn(list);
  const total = noPictures();
  for (const [property, value] of declarations(list))
    addPictures(total, picturesOf(property, value));
  return total;
}

/**
 * The declarations of a list of declarations as [property, value]. Every declaration Chromium
 * reads starts after a semicolon or at the start, unless a comment, a rule or an at-rule hides
 * its start; so a split at every semicolon, those in strings too, holds all of them, and some
 * more. A list with a `{`, `}`, `@` or comment is read only when it cannot reference, inherit or
 * define a custom property: then a hidden declaration can only hold what picturesIn counts in its
 * text.
 */
export function declarations(list: string): [string, string][] {
  const risky = /url\(|var\(|inherit|--/i.test(list);
  if (risky && /[{}@]|\/\*/.test(list)) {
    throw new SvgRefusal("a style attribute that is more than declarations");
  }
  const found: [string, string][] = [];
  for (const declaration of list.split(";")) {
    // a declaration without a colon is no declaration, and Chromium skips it
    const colon = declaration.indexOf(":");
    if (colon === -1) continue;
    found.push([
      declaration.slice(0, colon).trim().toLowerCase(),
      declaration.slice(colon + 1).trim(),
    ]);
  }
  return found;
}

/** A rule of a stylesheet: its selector and its declarations, without comments. */
interface StyleRule {
  readonly selector: string;
  readonly body: string;
}

/** A stylesheet as its rules, and the text of what is not a plain rule: at-rules, nested rules. */
export interface Stylesheet {
  readonly rules: StyleRule[];
  readonly loose: string;
}

const CLOSERS = new Map([
  ["{", "}"],
  ["(", ")"],
  ["[", "]"],
]);
const isCloser = (text: string) => text === "}" || text === ")" || text === "]";
const unreadable = () => new SvgRefusal("CSS the check cannot read");

/** The end of the string that starts at `at`; a string ends on its line, as CSS has it. */
function stringEnd(css: string, at: number): number {
  const quote = css[at] ?? "";
  for (let end = at + 1; end < css.length; end += 1) {
    if (css[end] === quote) return end + 1;
    if (css[end] === "\n" || css[end] === "\r" || css[end] === "\f") break;
  }
  throw unreadable();
}

/** The start of a url(), with the space after its bracket. */
const URL_START = /url\(\s*/iy;

/** The next part of the text at `at`: a comment, a string, an unquoted url() or one character. */
function partAt(css: string, at: number): { end: number; text: string } {
  if (css.startsWith("/*", at)) {
    const end = css.indexOf("*/", at + 2);
    if (end === -1) throw unreadable();
    return { end: end + 2, text: " " };
  }
  if (css[at] === '"' || css[at] === "'") {
    const end = stringEnd(css, at);
    return { end, text: css.slice(at, end) };
  }
  URL_START.lastIndex = at;
  const url = URL_START.exec(css)?.[0];
  const quoted = /['"]/.test(css[at + (url?.length ?? 0)] ?? "");
  if (url !== undefined && !quoted && !/[\w-]/.test(css[at - 1] ?? "")) {
    // unquoted, an address ends at the first ")", also as a bad URL with a quote or space inside
    const end = css.indexOf(")", at);
    if (end === -1) throw unreadable();
    return { end: end + 1, text: css.slice(at, end + 1) };
  }
  return { end: at + 1, text: css[at] ?? "" };
}

/**
 * CSS with each comment read as a space, as Chromium reads it, while strings and unquoted url()
 * stay whole. Throws an SvgRefusal for an open comment, string or url().
 */
export function withoutComments(css: string): string {
  let out = "";
  for (let at = 0; at < css.length;) {
    const { end, text } = partAt(css, at);
    out += text;
    at = end;
  }
  return out;
}

/**
 * The stylesheet of a <style> element, read as CSS reads it: comments go, strings and url() stay
 * whole, and brackets nest. A rule nested in another, a rule with a comment in its selector, or
 * any at-rule such as @keyframes, which can animate a filter, goes into `loose`. Throws an SvgRefusal for what is not well-formed CSS: an
 * open comment, string or bracket, or a bracket closed by the wrong one.
 */
export function readStylesheet(css: string): Stylesheet {
  const rules: StyleRule[] = [];
  let loose = "";
  let prelude = "";
  let body = "";
  let nested = false;
  // a comment in a selector joins what is either side of it, unlike the space it is read as
  let commented = false;
  const open: string[] = [];
  for (let at = 0; at < css.length;) {
    if (open.length === 0 && css.startsWith("/*", at)) commented = true;
    const { end, text } = partAt(css, at);
    at = end;
    const closer = CLOSERS.get(text);
    if (closer !== undefined) open.push(closer);
    else if (isCloser(text)) {
      if (open.pop() !== text) throw unreadable();
    }
    if (open.length === 0 && text === "}") {
      const isRule = !nested && !commented && !prelude.trimStart().startsWith("@");
      if (isRule) rules.push({ selector: prelude.trim(), body });
      else loose += `${prelude}{${body}}`;
      [prelude, body, nested, commented] = ["", "", false, false];
    } else if (open[0] === "}" && !(open.length === 1 && text === "{")) {
      nested ||= text === "{";
      body += text;
    } else if (open.length === 0 && text === ";") {
      // an at-rule without a block, such as @charset
      loose += `${prelude};`;
      prelude = "";
    } else if (open[0] !== "}") prelude += text;
  }
  if (open.length > 0) throw unreadable();
  return { rules, loose: loose + prelude };
}

/**
 * Splits CSS at each `separator` outside strings and brackets. The text comes from
 * readStylesheet, so its strings and brackets are well-formed.
 */
export function splitTop(css: string, separator: string): string[] {
  const parts: string[] = [];
  let part = "";
  let depth = 0;
  for (let at = 0; at < css.length;) {
    const { end, text } = partAt(css, at);
    at = end;
    if (CLOSERS.has(text)) depth += 1;
    else if (isCloser(text)) depth -= 1;
    if (depth === 0 && text === separator) {
      parts.push(part);
      part = "";
    } else part += text;
  }
  return [...parts, part];
}
