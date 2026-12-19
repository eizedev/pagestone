// Steps in boxes, each a title and short lines that read on as one sentence: the shared parts of
// the render's pipeline (pipeline-parts.ts) and of the chain around Pagestone (chain-parts.ts), and
// the narrow layout both use for phones, the boxes one below the other.
import type { DocImage } from "../doc-images.ts";
import type { Palette } from "./palette.ts";
import { arrowDown, box, engineBox, type Area } from "./parts.ts";
import { text } from "./svg.ts";

/** A step: its title, then its quieter lines. */
export type Step = readonly [string, ...string[]];

const ROW = 18;

/** The height of a step's box: its title and the most lines any of `steps` has. */
export function stepHeight(steps: readonly Step[]): number {
  return 34 + Math.max(...steps.map((s) => s.length - 1)) * ROW + 10;
}

/** One step in its box, `height` high; `engine` draws Pagestone's frame around it. */
export function drawStep(
  [title, ...rows]: Step,
  area: Area,
  height: number,
  c: Palette,
  engine = false,
): string[] {
  const frame = { ...area, height };
  const x = area.x + 12;
  return [
    engine ? engineBox(frame, c) : box(frame, c),
    text(title, { x, y: area.y + 24, size: 14, weight: 600, fill: c.text }),
    ...rows.map((row, r) => text(row, { x, y: area.y + 44 + r * ROW, size: 12.5, fill: c.sub })),
  ];
}

const NARROW = 360;
const NARROW_SPACE = 26;
const NARROW_STEP = { x: 14, y: 14, width: NARROW - 28 };

/** The narrow image of `count` steps one below the other, 360 wide like the other narrow images. */
export function narrowSteps(
  image: { name: string; title: string; count: number; height: number },
  step: (i: number, area: Area, c: Palette) => string[],
): DocImage {
  const { count, height } = image;
  const draw = (c: Palette): string[] =>
    Array.from({ length: count }, (_, i) => {
      const y = NARROW_STEP.y + i * (height + NARROW_SPACE);
      const arrow =
        i < count - 1
          ? arrowDown(NARROW / 2, y + height + 2, y + height + NARROW_SPACE - 2, c)
          : [];
      return [...step(i, { ...NARROW_STEP, y, height }, c), ...arrow];
    }).flat();
  return {
    name: image.name,
    width: NARROW,
    height: NARROW_STEP.y + count * (height + NARROW_SPACE) - NARROW_SPACE + 14,
    title: image.title,
    draw: (c) => draw(c).join("\n"),
  };
}
