// The chart's profile of the SVG check, and the one path a chart's SVG takes to the print page.
// A chart goes into the page inline, not as an image, so it is held to more than a drawing
// (check.ts): DOMPurify keeps only the elements of CHART_ELEMENTS and the attributes below, each
// value in its expected form, and drops the rest. The SVG of a third-party renderer is not trusted
// as it comes, however the options it was given were checked. Like a drawing, what stays of a chart keeps
// within the bounds of nesting and elements and the cost of its references (cost.ts). It also gives each chart's ids a
// prefix of the caller's choosing: ECharts numbers them by a counter of the process, so two charts
// on one page could clash, and the same chart would differ between renders.
//
// It is a defence of its own, not a replacement for the print page's sandbox (AGENTS.md,
// rendering rules): the print page runs without JavaScript and loads nothing but `data:` URLs.
import type { Config, UponSanitizeAttributeHookEvent } from "dompurify";
import { createPurifier } from "../purifier.ts";
import { drawingCost } from "./cost.ts";
import { CHART_ELEMENTS } from "./elements.ts";
import { SVG_LIMITS } from "./limits.ts";
import { scanTree } from "./scan.ts";

/** The elements as the HTML parser DOMPurify uses names them before it adjusts their case. */
const ALLOWED_TAGS = CHART_ELEMENTS.map((name) => name.toLowerCase());

/** The attributes. None of them is an address: `href` and `xlink:href` are left out. */
const ALLOWED_ATTR = [
  ...["viewbox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry"],
  ...["d", "points", "transform", "offset", "gradientunits", "gradienttransform", "id"],
  ...["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "opacity"],
  ...["stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray"],
  ...["stroke-dashoffset", "stop-color", "stop-opacity", "clip-path", "paint-order"],
  ...["dominant-baseline", "text-anchor", "style"],
];

const CONFIG = Object.freeze({
  ALLOWED_TAGS,
  ALLOWED_ATTR,
  // no attribute here is an address; the hook below checks every value's form instead
  ADD_URI_SAFE_ATTR: ALLOWED_ATTR,
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  // the sanitised tree, so that the cost of its references is counted on what stays
  RETURN_DOM: true,
} satisfies Config);

/** An id ECharts gives: `zr`, the counter, `-`, and the element's own part. */
const ECHARTS_ID = /^zr\d+-([A-Za-z0-9-]+)$/;
const REFERENCE = /^url\(#zr\d+-([A-Za-z0-9-]+)\)$/;
const COLOUR = /^(?:none|#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+%?(?:\s*,\s*[\d.]+%?){2,3}\s*\))$/i;
/**
 * The font declarations ECharts writes into `style`, and nothing else. A font name has the
 * characters of FONT_NAME_PATTERN (tokens/values.ts).
 */
const DECLARATION =
  /^(?:font-size:\d+(?:\.\d+)?px|font-family:[\p{L}\p{M}\p{N} ,'_.-]+|font-weight:(?:normal|bold|\d{1,4})|font-style:(?:normal|italic))$/u;
/**
 * Numbers, path commands and transforms: no quotes, colons, semicolons, angle brackets or `#`, so
 * no reference to anything; `url(` only where `checked` rewrites it.
 */
const PLAIN = /^(?!.*url\()[A-Za-z0-9\s.,()+%-]*$/i;

/** The value an attribute keeps, with ids prefixed, or undefined to drop it. */
function checked(name: string, value: string, prefix: string): string | undefined {
  const reference = (match: RegExpExecArray | null) =>
    match ? `url(#${prefix}-${match[1] ?? ""})` : undefined;
  switch (name) {
    case "id": {
      const match = ECHARTS_ID.exec(value);
      return match ? `${prefix}-${match[1] ?? ""}` : undefined;
    }
    case "clip-path":
      return reference(REFERENCE.exec(value));
    case "fill":
    case "stroke":
    case "stop-color":
      return COLOUR.test(value) ? value : reference(REFERENCE.exec(value));
    case "style": {
      const declarations = value.split(";").filter((part) => part.trim() !== "");
      return declarations.every((part) => DECLARATION.test(part.trim())) ? value : undefined;
    }
    default:
      return PLAIN.test(value) ? value : undefined;
  }
}

const purifier = createPurifier();
// the prefix of the call in progress; sanitize() is synchronous, so no other call can see it
let prefix = "";
purifier.addHook("uponSanitizeAttribute", (_node, event: UponSanitizeAttributeHookEvent) => {
  const value = checked(event.attrName, event.attrValue, prefix);
  if (value === undefined) event.keepAttr = false;
  else event.attrValue = value;
});

/** Ids a chart may be given: they start the chart's own ids, which must be unique on the page. */
export const ID_PREFIX = /^[a-z][a-z0-9-]{0,63}$/;

/**
 * The chart's SVG with only the allowed elements and attributes, each attribute in its expected
 * form, and every id and reference to one starting with `idPrefix` (which matches ID_PREFIX).
 * Throws an SvgRefusal for an SVG past the parser's bounds or the cost limit (limits.ts).
 */
export function sanitiseSvg(svg: string, idPrefix: string): string {
  prefix = idPrefix;
  let body: Element | null;
  try {
    body = purifier.sanitize(svg, CONFIG);
  } finally {
    prefix = "";
  }
  // the whole of what stays, which is one root as ECharts writes it, and anything beside it
  if (body) {
    scanTree(body, SVG_LIMITS);
    drawingCost(body, SVG_LIMITS);
  }
  return body?.innerHTML ?? "";
}
