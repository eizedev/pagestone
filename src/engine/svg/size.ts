// The size of the image an SVG becomes, from its viewBox: an image needs a size of its own, and an
// image larger than any page is refused. A caller's drawing without a viewBox takes it from its
// width and height, which then are in CSS pixels; a diagram always has one.
import type { SvgLimits } from "./limits.ts";
import { SvgRefusal } from "./refusal.ts";

/** CSS pixels per unit of a length in SVG. Percentages and font-relative units have no size alone. */
const PX_PER_UNIT: Readonly<Record<string, number>> = {
  "": 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

/** A width or height in CSS pixels, or NaN for one without a size of its own. */
function pixels(length: string | null): number {
  const match = /^\s*([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(length ?? "");
  const unit = match?.[2]?.toLowerCase() ?? "%";
  return Object.hasOwn(PX_PER_UNIT, unit)
    ? Number(match?.[1]) * (PX_PER_UNIT[unit] ?? Number.NaN)
    : Number.NaN;
}

/**
 * Sets the width and height of the image from its viewBox, within the bounds, and drops any size
 * the SVG gave itself, with Mermaid's max-width for a web page. With `fromSize`, an SVG without a
 * viewBox gets one from its width and height.
 */
export function setSize(root: Element, limits: SvgLimits, fromSize: boolean): void {
  if (fromSize && !root.hasAttribute("viewBox")) {
    const width = pixels(root.getAttribute("width"));
    const height = pixels(root.getAttribute("height"));
    if (width > 0 && height > 0)
      root.setAttribute("viewBox", `0 0 ${String(width)} ${String(height)}`);
  }
  const [, , width = Number.NaN, height = Number.NaN] = (root.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!(width > 0 && height > 0)) throw new SvgRefusal("no usable viewBox");
  if (width > limits.size || height > limits.size || width * height > limits.area) {
    throw new SvgRefusal("an image larger than any page");
  }
  root.setAttribute("width", String(Math.ceil(width)));
  root.setAttribute("height", String(Math.ceil(height)));
  root.removeAttribute("style");
}
