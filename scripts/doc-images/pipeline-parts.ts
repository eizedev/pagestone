// The steps of one render inside Pagestone, for developers: the image on the concepts page, wide
// (pipeline.ts, two rows of steps) and for phones (pipeline-narrow.ts, one below the other). The
// steps are those of src/engine/render.ts and of the time limit on docs/concepts/index.md, with
// the check of the request before them.
import { DATA, DIAGRAMS, either } from "./formats.ts";
import type { Palette } from "./palette.ts";
import { box, type Area } from "./parts.ts";
import { text } from "./svg.ts";

/** Each step: what it does, and on what, in short lines that read on as one sentence. */
const STEPS: readonly (readonly [string, ...string[]])[] = [
  ["Validates", "the request", "and its design"],
  ["Reads", "the data,", either(DATA)],
  ["Draws", "the diagrams", `with ${either(DIAGRAMS)}`],
  ["Renders", "each block,", "charts with ECharts"],
  ["Fills", "the template:", "LiquidJS in a worker"],
  ["Prints", "in a sandboxed", "Chromium, then", "checks the PDF"],
];

export const STEP_COUNT = STEPS.length;
const ROW = 18;
/** The height of a step's box: its title and the most lines any step has. */
export const STEP_HEIGHT = 34 + Math.max(...STEPS.map((s) => s.length - 1)) * ROW + 10;

/** The SVG title of both layouts and the alt text where they are shown, read from the steps. */
export const PIPELINE_TITLE = `One render inside Pagestone: it ${STEPS.map(
  ([title, ...rows]) => `${title.toLowerCase()} ${rows.join(" ").replace(/,$/, "")}`,
).join("; ")}.`;

/** Step number `i` in its box. */
export function step(i: number, area: Area, c: Palette): string[] {
  const [title, ...rows] = STEPS[i] ?? [""];
  const x = area.x + 12;
  return [
    box({ ...area, height: STEP_HEIGHT }, c),
    text(title, { x, y: area.y + 24, size: 14, weight: 600, fill: c.text }),
    ...rows.map((row, r) => text(row, { x, y: area.y + 44 + r * ROW, size: 12.5, fill: c.sub })),
  ];
}
