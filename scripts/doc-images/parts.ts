// The parts every doc image draws: boxes, labels, pills, code, arrows, the folded sheet and the
// logo. Each part is drawn at the position it is given, so the wide and the narrow layout of an
// image differ only in where the parts go. The corner radii of the boxes live here, so the drawing
// files hold no measures of their own (test/repository/literals.test.ts).
import { readFileSync } from "node:fs";
import type { Palette } from "./palette.ts";
import { embed, head, path, rect, stroke, text } from "./svg.ts";

/** The text sizes: a box's title, its quieter lines, and code. */
export const TITLE = 16;
export const SUB = 13.5;
const CODE = 12;
/** The distance from one quieter line, or one line of code, to the next. */
export const LINE = 19;
const CODE_LINE = 17;

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Point = [number, number];

/**
 * About how wide a text is in the reader's system font, generous for wide fonts, so a layout can
 * place what follows it: capitals and digits are wider than small letters, spaces narrower.
 */
function measure(s: string, size: number): number {
  let em = 0;
  for (const ch of s) {
    em += ch === " " ? 0.3 : /[A-Z0-9]/.test(ch) ? 0.7 : /[.,:;'|()]/.test(ch) ? 0.32 : 0.6;
  }
  return em * size;
}

/** A plain box; dashed, in a stronger colour, for something optional. */
export function box(area: Area, c: Palette, dashed = false): string {
  return rect({
    ...area,
    radius: 10,
    fill: c.bg,
    ...(dashed ? { stroke: c.sub, dash: "6 5" } : { stroke: c.line }),
  });
}

/** A box with a bar in its colour down its left edge; dashed for something optional. */
export function card(area: Area, colour: string, c: Palette, dashed = false): string[] {
  return [
    box(area, c, dashed),
    rect({
      x: area.x + 12,
      y: area.y + 14,
      width: 6,
      height: area.height - 28,
      radius: 3,
      fill: colour,
    }),
  ];
}

/** The box of the engine, outlined in blue. */
export function engineBox(area: Area, c: Palette): string {
  return rect({ ...area, radius: 12, fill: c.bg, stroke: c.blue, strokeWidth: 2 });
}

/** A frame around what runs in one place, such as the operator's server. */
export function frame(area: Area, c: Palette): string {
  return rect({ ...area, radius: 14, stroke: c.sub });
}

/** A part's heading above its boxes. */
export function heading(s: string, x: number, y: number, c: Palette): string {
  return text(s, { x, y, size: 13, weight: 600, fill: c.sub });
}

/** A title and quieter lines below it; `anchor` aligns them. */
export function lines(
  title: string,
  rows: readonly string[],
  x: number,
  y: number,
  c: Palette,
  anchor?: "middle" | "end",
): string[] {
  const align = anchor === undefined ? {} : { anchor };
  return [
    text(title, { x, y, size: TITLE, weight: 600, fill: c.text, ...align }),
    ...rows.map((row, i) =>
      text(row, { x, y: y + 21 + i * LINE, size: SUB, fill: c.sub, ...align }),
    ),
  ];
}

const PILL = { height: 24, pad: 10, space: 8 };

/** Words in pills in a row from (x, top): outlined in `colour`, or filled quietly without one. */
export function pills(
  words: readonly string[],
  x: number,
  top: number,
  c: Palette,
  colour?: string,
): string[] {
  let left = x;
  return words.flatMap((word) => {
    const width = measure(word, SUB) + 2 * PILL.pad;
    const at = left;
    left += width + PILL.space;
    return [
      rect({
        x: at,
        y: top,
        width,
        height: PILL.height,
        radius: PILL.height / 2,
        ...(colour === undefined ? { fill: c.line } : { fill: c.bg, stroke: colour }),
      }),
      text(word, {
        x: at + width / 2,
        y: top + 17,
        size: SUB,
        weight: 600,
        fill: c.text,
        anchor: "middle",
      }),
    ];
  });
}

/** The height that `count` lines of code take in their box. */
export const codeHeight = (count: number): number => count * CODE_LINE + 12;

/** Lines of code in a quiet box, from the top of the area. */
export function code(rows: readonly string[], area: Area, c: Palette): string[] {
  return [
    rect({ ...area, radius: 6, stroke: c.line }),
    ...rows.map((row, i) =>
      text(row, {
        x: area.x + 10,
        y: area.y + 20 + i * CODE_LINE,
        size: CODE,
        fill: c.text,
        mono: true,
      }),
    ),
  ];
}

/** An arrow from (x1, y) to the right, its tip at x2. */
export function arrowRight(x1: number, y: number, x2: number, c: Palette): string[] {
  return [stroke(path`M${x1} ${y} H${x2 - 4}`, c.sub), head(x2, y, "right", c.sub)];
}

/** An arrow from (x, y1) down, its tip at y2. */
export function arrowDown(x: number, y1: number, y2: number, c: Palette): string[] {
  return [stroke(path`M${x} ${y1} V${y2 - 4}`, c.sub), head(x, y2, "down", c.sub)];
}

/** A sheet of paper with its top right corner folded: its outline and the folded corner. */
export function sheet(area: Area & { fold: number }): { outline: Point[]; corner: Point[] } {
  const { x, y, width: w, height: h, fold } = area;
  return {
    outline: [
      [x, y],
      [x + w - fold, y],
      [x + w, y + fold],
      [x + w, y + h],
      [x, y + h],
    ],
    corner: [
      [x + w - fold, y],
      [x + w - fold, y + fold],
      [x + w, y + fold],
    ],
  };
}

/** The Pagestone icon from assets/, made in eizedev/brand, so it is drawn in one place. */
export function logo(area: Area): string {
  return embed(readFileSync(new URL("../../assets/icon.svg", import.meta.url), "utf8"), area);
}
