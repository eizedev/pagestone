// The SVG elements a report draws, in one list for every source. A drawing (a diagram's or a
// caller's) may hold any of DRAWING_ELEMENTS; a chart only CHART_ELEMENTS, the few ECharts writes.
// What is in neither is refused in a drawing and dropped from a chart: scripts, HTML, links,
// pictures, animation, fonts and every element Chromium does not draw.

/** What a chart is drawn with: shapes, text, groups, clip paths and gradients. */
export const CHART_ELEMENTS: readonly string[] = [
  ...["svg", "g", "defs", "clipPath", "linearGradient", "radialGradient", "stop"],
  ...["path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan"],
];

/** Filter primitives Chromium computes pixel by pixel: each costs as much as many others. */
export const COSTLY_PRIMITIVES = new Set([
  ...["feConvolveMatrix", "feMorphology", "feTurbulence", "feDisplacementMap"],
  ...["feDiffuseLighting", "feSpecularLighting"],
]);

/** The other filter primitives, and the parts of primitives that are no primitive themselves. */
const FILTER_PRIMITIVES = [
  ...["feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feDropShadow"],
  ...["feFlood", "feGaussianBlur", "feImage", "feMerge", "feOffset", "feTile"],
];
const PRIMITIVE_PARTS = [
  ...["feFuncA", "feFuncB", "feFuncG", "feFuncR", "feMergeNode"],
  ...["feDistantLight", "fePointLight", "feSpotLight"],
];

/** Every primitive of a filter, costly or not, for what a filter costs (references.ts). */
export const PRIMITIVES = new Set([...FILTER_PRIMITIVES, ...COSTLY_PRIMITIVES]);

/** What a drawing may hold: what a chart may, and what drawing programs and Mermaid add. */
export const DRAWING_ELEMENTS = new Set([
  ...CHART_ELEMENTS,
  ...["title", "desc", "style", "symbol", "use", "switch", "textPath"],
  ...["marker", "mask", "pattern", "filter", ...PRIMITIVES, ...PRIMITIVE_PARTS],
]);
