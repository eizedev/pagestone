// The steps of one render, side by side with arrows between them, for the concepts page.
// pipeline-narrow.ts puts them one below the other for phones.
import type { DocImage } from "../doc-images.ts";
import { PIPELINE_TITLE, step, STEP_COUNT, STEP_HEIGHT } from "./pipeline-parts.ts";
import type { Palette } from "./palette.ts";
import { arrowRight } from "./parts.ts";

const WIDTH = 866;
const SPACE = 20;
const STEP = { y: 14, width: (WIDTH - 28 - (STEP_COUNT - 1) * SPACE) / STEP_COUNT };

function draw(c: Palette): string[] {
  return Array.from({ length: STEP_COUNT }, (_, i) => {
    const x = 14 + i * (STEP.width + SPACE);
    const arrow =
      i < STEP_COUNT - 1
        ? arrowRight(x + STEP.width + 2, STEP.y + 30, x + STEP.width + SPACE - 2, c)
        : [];
    return [...step(i, { x, y: STEP.y, width: STEP.width, height: STEP_HEIGHT }, c), ...arrow];
  }).flat();
}

export const pipeline: DocImage = {
  name: "pipeline",
  width: WIDTH,
  height: STEP.y + STEP_HEIGHT + 14,
  title: PIPELINE_TITLE,
  draw: (c) => draw(c).join("\n"),
};
