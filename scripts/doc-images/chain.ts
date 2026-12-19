// The chain of docs/concepts/chain.md in one row, with arrows between the steps: 640 wide, the
// column of a concepts page. chain-narrow.ts puts the steps one below the other for phones.
import type { DocImage } from "../doc-images.ts";
import { CHAIN_TITLE, step, STEP_COUNT, STEP_HEIGHT } from "./chain-parts.ts";
import type { Palette } from "./palette.ts";
import { arrowRight } from "./parts.ts";

const WIDTH = 640;
const SPACE = 24;
const STEP_WIDTH = (WIDTH - 28 - (STEP_COUNT - 1) * SPACE) / STEP_COUNT;

function draw(c: Palette): string[] {
  return Array.from({ length: STEP_COUNT }, (_, i) => {
    const x = 14 + i * (STEP_WIDTH + SPACE);
    const arrow =
      i < STEP_COUNT - 1
        ? arrowRight(x + STEP_WIDTH + 2, 14 + 30, x + STEP_WIDTH + SPACE - 2, c)
        : [];
    return [...step(i, { x, y: 14, width: STEP_WIDTH, height: STEP_HEIGHT }, c), ...arrow];
  }).flat();
}

export const chain: DocImage = {
  name: "chain",
  width: WIDTH,
  height: 14 + STEP_HEIGHT + 14,
  title: CHAIN_TITLE,
  draw: (c) => draw(c).join("\n"),
};
