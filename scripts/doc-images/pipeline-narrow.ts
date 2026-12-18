// The steps of one render for phones: the boxes of pipeline.ts one below the other, 360 wide like
// the other narrow images.
import type { DocImage } from "../doc-images.ts";
import { PIPELINE_TITLE, step, STEP_COUNT, STEP_HEIGHT } from "./pipeline-parts.ts";
import type { Palette } from "./palette.ts";
import { arrowDown } from "./parts.ts";

const WIDTH = 360;
const SPACE = 26;
const STEP = { x: 14, y: 14, width: WIDTH - 28 };

function draw(c: Palette): string[] {
  return Array.from({ length: STEP_COUNT }, (_, i) => {
    const y = STEP.y + i * (STEP_HEIGHT + SPACE);
    const arrow =
      i < STEP_COUNT - 1
        ? arrowDown(WIDTH / 2, y + STEP_HEIGHT + 2, y + STEP_HEIGHT + SPACE - 2, c)
        : [];
    return [...step(i, { ...STEP, y, height: STEP_HEIGHT }, c), ...arrow];
  }).flat();
}

export const pipelineNarrow: DocImage = {
  name: "pipeline-narrow",
  width: WIDTH,
  height: STEP.y + STEP_COUNT * (STEP_HEIGHT + SPACE) - SPACE + 14,
  title: PIPELINE_TITLE,
  draw: (c) => draw(c).join("\n"),
};
