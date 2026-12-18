// The steps of one render in two rows, with arrows between them, for the concepts page, whose
// column is narrower than the start page's: 640 wide, so its text stays near its size there.
// pipeline-narrow.ts puts the steps one below the other for phones.
import type { DocImage } from "../doc-images.ts";
import { PIPELINE_TITLE, step, STEP_COUNT, STEP_HEIGHT } from "./pipeline-parts.ts";
import type { Palette } from "./palette.ts";
import { arrowRight } from "./parts.ts";
import { head, path, stroke } from "./svg.ts";

const WIDTH = 640;
const PER_ROW = Math.ceil(STEP_COUNT / 2);
const SPACE = 22;
const ROWS_GAP = 40;
const STEP_WIDTH = (WIDTH - 28 - (PER_ROW - 1) * SPACE) / PER_ROW;

/** The top left corner of step `i`. */
function at(i: number): [number, number] {
  const column = i % PER_ROW;
  const row = Math.floor(i / PER_ROW);
  return [14 + column * (STEP_WIDTH + SPACE), 14 + row * (STEP_HEIGHT + ROWS_GAP)];
}

/** The arrow from step `i` to the next: to the right, or from the end of a row to the next row. */
function arrow(i: number, c: Palette): string[] {
  const [x, y] = at(i);
  const [nx, ny] = at(i + 1);
  if (ny === y) return arrowRight(x + STEP_WIDTH + 2, y + 30, nx - 2, c);
  const middle = y + STEP_HEIGHT + ROWS_GAP / 2;
  const from = x + STEP_WIDTH / 2;
  const to = nx + STEP_WIDTH / 2;
  return [
    stroke(path`M${from} ${y + STEP_HEIGHT + 2} V${middle} H${to} V${ny - 6}`, c.sub),
    head(to, ny - 2, "down", c.sub),
  ];
}

function draw(c: Palette): string[] {
  return Array.from({ length: STEP_COUNT }, (_, i) => {
    const [x, y] = at(i);
    return [
      ...step(i, { x, y, width: STEP_WIDTH, height: STEP_HEIGHT }, c),
      ...(i < STEP_COUNT - 1 ? arrow(i, c) : []),
    ];
  }).flat();
}

export const pipeline: DocImage = {
  name: "pipeline",
  width: WIDTH,
  height: at(STEP_COUNT - 1)[1] + STEP_HEIGHT + 14,
  title: PIPELINE_TITLE,
  draw: (c) => draw(c).join("\n"),
};
