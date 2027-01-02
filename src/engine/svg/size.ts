// The size of the image an SVG becomes, from its viewBox: an image needs a size of its own, and an
// image larger than any page is refused. A caller's drawing without a viewBox takes it from its
// width and height, which then are in CSS pixels; a diagram always has one.
import type { SvgLimits } from "./limits.ts";
import { SvgRefusal } from "./refusal.ts";
import { lengthInPixels } from "./units.ts";

/** A width or height in CSS pixels, or NaN for one without a size of its own or below 0. */
function pixels(length: string | null): number {
  const px = lengthInPixels(length ?? "");
  return px >= 0 ? px : Number.NaN;
}

/**
 * Sets the width and height of the image from its viewBox, within the bounds, and drops any size
 * the SVG gave itself, with Mermaid's max-width for a web page. With `fromSize`, an SVG without a
 * viewBox gets one from its width and height. With `leastSize`, a smaller image is scaled up until
 * its longer side has that many pixels.
 */
export function setSize(
  root: Element,
  limits: SvgLimits,
  { fromSize, leastSize = 0 }: { fromSize: boolean; leastSize?: number | undefined },
): void {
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
  const scale = Math.max(1, leastSize / Math.max(width, height));
  root.setAttribute("width", String(Math.ceil(width * scale)));
  root.setAttribute("height", String(Math.ceil(height * scale)));
  root.removeAttribute("style");
}
