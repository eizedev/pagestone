// The steps of one render inside Pagestone, for developers: the image on the concepts page, wide
// (pipeline.ts, steps side by side) and for phones (pipeline-narrow.ts, one below the other). The
// steps follow src/engine/render.ts and the time limit's steps on docs/concepts/index.md.
import type { Palette } from "./palette.ts";
import { box, type Area } from "./parts.ts";
import { text } from "./svg.ts";

/** Each step: what it does, and how, in short lines. */
const STEPS: readonly (readonly [string, ...string[]])[] = [
  ["Checks", "the request against", "the JSON Schemas"],
  ["Reads the data", "JSON or CSV,", "within its limits"],
  ["Draws", "charts (ECharts) and", "diagrams (Mermaid)", "as checked SVG"],
  ["Lays out", "the blocks in the", "template: LiquidJS", "in a worker"],
  ["Prints", "in a sandboxed", "headless Chromium,", "then checks the PDF"],
];

export const STEP_COUNT = STEPS.length;
const ROW = 18;
/** The height of a step's box: its title and the most lines any step has. */
export const STEP_HEIGHT = 34 + Math.max(...STEPS.map((s) => s.length - 1)) * ROW + 10;

/** The SVG title of both layouts and the alt text where they are shown. */
export const PIPELINE_TITLE =
  "One render inside Pagestone: it checks the request against the JSON Schemas, reads the data " +
  "within its limits, draws the charts with ECharts and the diagrams with Mermaid as checked SVG, " +
  "lays out the blocks in the template with LiquidJS in a worker, and prints in a sandboxed headless Chromium, " +
  "then checks the PDF.";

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
