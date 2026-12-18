// How every render answers what it prints: from which level it fails (src/engine/warnings.ts). The
// table of every setting is settings.ts; renderOptionsOf passes it to every render.
import type { FailOn } from "../warnings.ts";

/** The render's settings: the level a render fails from. */
export interface RenderSettings {
  readonly failOn: FailOn;
}

/** A render prints with warnings until the operator says otherwise. */
export const RENDER_DEFAULTS: RenderSettings = { failOn: "critical" };

/** Where the render's settings are explained. */
export const RENDER_DOCS = "reference/problems.md#failing-on-warnings";
