// Contrast between two colours, as WCAG 2.2 defines it, and the least contrast each use needs.
import type { ColorValue } from "./values.ts";

/**
 * The least contrast for each use: text needs 4.5:1 (WCAG 2.2, 1.4.3, normal text), a fill or a
 * line that carries meaning needs 3:1 against what is next to it (1.4.11, non-text contrast).
 */
export const MIN_CONTRAST = { text: 4.5, graphic: 3 } as const;

/** @internal exported for the design tokens' source and generator */
export type ContrastUse = keyof typeof MIN_CONTRAST;

function channel(unit: number): number {
  return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of an sRGB colour, from 0 (black) to 1 (white). */
function luminance({ components: [r, g, b] }: ColorValue): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The contrast ratio of two opaque colours, from 1 to 21, in either order. Alpha is ignored. */
export function contrastRatio(a: ColorValue, b: ColorValue): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}
