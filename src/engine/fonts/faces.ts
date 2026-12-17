// The one list of the font files Pagestone prints with: the templates embed them as data: addresses
// (embed.ts), and `npm run fonts` measures the body font's widths from the same files for charts
// (scripts/font-metrics.ts). They come from Fontsource packages, which are dependencies of the
// npm package, so the files are installed with Pagestone and never fetched.

/**
 * The subsets of each face: Latin and Latin Extended cover the languages of Western, Central and
 * Northern Europe.
 */
export const SUBSETS = ["latin", "latin-ext"] as const;

/** A face: one family in one weight, from one Fontsource package. */
export interface FontFace {
  /** The family name, as the design tokens name it (`font.family.body`, `font.family.mono`). */
  readonly family: string;
  readonly weight: number;
  /** The Fontsource package and the prefix of its file names. */
  readonly package: string;
  readonly prefix: string;
}

const inter = { family: "Inter", package: "@fontsource/inter", prefix: "inter" } as const;
const mono = {
  family: "JetBrains Mono",
  package: "@fontsource/jetbrains-mono",
  prefix: "jetbrains-mono",
} as const;

/**
 * The faces the default design uses. Code is bold where its text is, such as in a table's heading
 * or in bold Markdown: without its bold face, Chromium would draw a thickened regular face instead.
 */
export const FACES = {
  regular: { ...inter, weight: 400 },
  bold: { ...inter, weight: 700 },
  mono: { ...mono, weight: 400 },
  monoBold: { ...mono, weight: 700 },
} as const satisfies Record<string, FontFace>;

const dejavu = {
  family: "DejaVu Sans",
  package: "@fontsource/dejavu-sans",
  prefix: "dejavu-sans",
} as const;

/**
 * The faces of the symbol font, which the default design names after Inter and JetBrains Mono:
 * arrows, check marks, shapes and maths operators their subsets lack (#26). Fontsource ships DejaVu
 * Sans whole, as one file per face named `latin`, with no unicode range: a browser takes from it
 * only what the faces before it in the family list do not have.
 */
export const SYMBOL_FACES = [
  { ...dejavu, weight: 400 },
  { ...dejavu, weight: 700 },
] as const satisfies readonly FontFace[];

/**
 * The module name of a face's file in one subset, such as
 * `@fontsource/inter/files/inter-latin-400-normal.woff`. WOFF 1.0, because the font metrics read
 * its tables with node:zlib alone.
 */
export function faceFile(face: FontFace, subset: (typeof SUBSETS)[number]): string {
  return `${face.package}/files/${face.prefix}-${subset}-${String(face.weight)}-normal.woff`;
}
