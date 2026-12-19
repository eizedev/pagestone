// Pagestone as the last step of a chain, for the page docs/concepts/chain.md: wide (chain.ts, the
// steps in one row) and for phones (chain-narrow.ts, one below the other). The first three steps
// are other tools in plain boxes; Pagestone's step has the engine's frame.
import type { Palette } from "./palette.ts";
import type { Area } from "./parts.ts";
import { drawStep, stepHeight, type Step } from "./steps.ts";

/** Each step: what happens, and who does it, in short lines that read on as one sentence. */
const STEPS: readonly Step[] = [
  ["Arrives", "a document from", "someone else,", "such as a PDF"],
  ["Reads", "an AI client, or", "an OCR or", "extraction tool"],
  ["Shapes", "a script or the", "AI client: JSON,", "with its own data"],
  ["Prints", "Pagestone, by", "REST or MCP, in", "your design"],
];

export const STEP_COUNT = STEPS.length;
export const STEP_HEIGHT = stepHeight(STEPS);

/** The SVG title of both layouts and the alt text where they are shown: the steps as a sentence. */
export const CHAIN_TITLE =
  "Pagestone in a chain: a document from someone else, such as a PDF, arrives; an AI client, or " +
  "an OCR or extraction tool, reads it; a script or the AI client shapes the data into JSON, with " +
  "its own data; Pagestone prints the PDF in your design, by REST or MCP.";

/** Step number `i` in its box; the last one is Pagestone's. */
export function step(i: number, area: Area, c: Palette): string[] {
  return drawStep(STEPS[i] ?? [""], area, STEP_HEIGHT, c, i === STEP_COUNT - 1);
}
