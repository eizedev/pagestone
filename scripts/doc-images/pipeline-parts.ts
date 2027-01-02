// The steps of one render inside Pagestone, for developers: the image on the concepts page, wide
// (pipeline.ts, two rows of steps) and for phones (pipeline-narrow.ts, one below the other). The
// steps are those of src/engine/render.ts and of the time limit on docs/concepts/index.md, with
// the check of the request before them.
import { DATA, DIAGRAMS, either } from "./formats.ts";
import type { Palette } from "./palette.ts";
import type { Area } from "./parts.ts";
import { drawStep, stepHeight, type Step } from "./steps.ts";

/** Each step: what it does, and on what, in short lines that read on as one sentence. */
const STEPS: readonly Step[] = [
  ["Validates", "the request", "and its template"],
  ["Reads", "the data,", either(DATA)],
  ["Draws", "the diagrams", `with ${either(DIAGRAMS)}`],
  ["Renders", "each block,", "charts with ECharts"],
  ["Fills", "the template:", "LiquidJS in a worker"],
  ["Prints", "in a sandboxed", "Chromium, then", "checks the PDF"],
];

export const STEP_COUNT = STEPS.length;
export const STEP_HEIGHT = stepHeight(STEPS);

/** The SVG title of both layouts and the alt text where they are shown, read from the steps. */
export const PIPELINE_TITLE = `One render inside Pagestone: it ${STEPS.map(
  ([title, ...rows]) => `${title.toLowerCase()} ${rows.join(" ").replace(/,$/, "")}`,
).join("; ")}.`;

/** Step number `i` in its box. */
export function step(i: number, area: Area, c: Palette): string[] {
  return drawStep(STEPS[i] ?? [""], area, STEP_HEIGHT, c);
}
