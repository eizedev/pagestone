// Runs a template in a worker with small, test-sized limits, and expects its TemplateError code.
import assert from "node:assert/strict";
import { runTemplate } from "../../../src/engine/templates/host.ts";
import {
  TEMPLATE_LIMITS,
  TemplateError,
  type TemplateErrorCode,
  type TemplateLimits,
} from "../../../src/engine/templates/limits.ts";

/** The worker with the test filters (test-worker.ts). */
export const TEST_WORKER = new URL("test-worker.ts", import.meta.url);

/** The limits of the tests: the defaults, with a short timeout so a test cannot hang. */
const LIMITS: TemplateLimits = { ...TEMPLATE_LIMITS, timeoutMs: 5_000 };

/** Renders the template `main` of `files` with `data`. */
export function render(
  files: Record<string, string>,
  data: Record<string, unknown> = {},
  limits: Partial<TemplateLimits> = {},
): Promise<string> {
  return runTemplate(
    { files, entry: "main", data, limits: { ...LIMITS, ...limits } },
    { worker: TEST_WORKER },
  );
}

/** Expects the render to fail with `code`, and returns the error. */
export async function rejects(
  rendering: Promise<string>,
  code: TemplateErrorCode,
): Promise<TemplateError> {
  try {
    await rendering;
  } catch (error) {
    assert.ok(error instanceof TemplateError, `not a TemplateError: ${String(error)}`);
    assert.equal(error.code, code, error.message);
    return error;
  }
  return assert.fail(`the render did not fail with ${code}`);
}
