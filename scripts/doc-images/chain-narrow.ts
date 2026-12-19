// The chain of docs/concepts/chain.md for phones: the boxes of chain.ts one below the other.
import { CHAIN_TITLE, step, STEP_COUNT, STEP_HEIGHT } from "./chain-parts.ts";
import { narrowSteps } from "./steps.ts";

export const chainNarrow = narrowSteps(
  { name: "chain-narrow", title: CHAIN_TITLE, count: STEP_COUNT, height: STEP_HEIGHT },
  step,
);
