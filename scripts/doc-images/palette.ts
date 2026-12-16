// The colours of the doc images, light and dark: the brand palette of eizedev/brand (lib/brand.py:
// One Light and One Dark). Whether they move to the design tokens is open in #69; until then this
// file is an exception of the literal check (test/repository/literals.test.ts).

export interface Palette {
  /** Which variant: part of each file name. */
  readonly name: "light" | "dark";
  /** The fill of a box: the page colour of the variant. */
  readonly bg: string;
  readonly green: string;
  readonly blue: string;
  readonly yellow: string;
  /** Headings and labels. */
  readonly text: string;
  /** Second lines and quieter labels. */
  readonly sub: string;
  /** Box outlines and arrows. */
  readonly line: string;
}

export const LIGHT: Palette = {
  name: "light",
  bg: "#ffffff",
  green: "#50a14f",
  blue: "#4078f2",
  yellow: "#c18401",
  text: "#1f2430",
  sub: "#5c6370",
  line: "#c8ccd4",
};

export const DARK: Palette = {
  name: "dark",
  bg: "#272e3d",
  green: "#98c379",
  blue: "#61afef",
  yellow: "#e5c07b",
  text: "#e6e9ef",
  sub: "#9aa3b2",
  line: "#4b5568",
};

export const PALETTES: readonly Palette[] = [LIGHT, DARK];
