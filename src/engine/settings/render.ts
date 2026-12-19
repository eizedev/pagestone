// How every render answers what it prints: from which level it fails (src/engine/warnings.ts), and
// whether its problems name columns and data sets (src/engine/problem-names.ts). The table of every
// setting is settings.ts; renderOptionsOf passes it to every render.
import type { FailOn } from "../warnings.ts";

/** The render's settings. */
export interface RenderSettings {
  /** The level a render fails from. */
  readonly failOn: FailOn;
  /** Whether a problem names the columns and the data set it is about. */
  readonly namesInProblems: boolean;
}

/**
 * A render prints with warnings until the operator says otherwise, and its problems name no column
 * and no data set: both can be customer data.
 */
export const RENDER_DEFAULTS: RenderSettings = { failOn: "critical", namesInProblems: false };

/** Where the render's level is explained. */
export const RENDER_DOCS = "reference/problems.md#failing-on-warnings";

/** Where the names in problems are explained. */
export const NAMES_DOCS = "reference/problems.md#names-in-problems";
