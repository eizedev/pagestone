// The steps of one render for phones: the boxes of pipeline.ts one below the other.
import { PIPELINE_TITLE, step, STEP_COUNT, STEP_HEIGHT } from "./pipeline-parts.ts";
import { narrowSteps } from "./steps.ts";

export const pipelineNarrow = narrowSteps(
  { name: "pipeline-narrow", title: PIPELINE_TITLE, count: STEP_COUNT, height: STEP_HEIGHT },
  step,
);
