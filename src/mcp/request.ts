// The render request a tool takes, checked the same way over stdio and HTTP: its size against
// limits.requestBytes as JSON in UTF-8, then the schemas. Its codes are those REST answers with
// (request-too-large, request-invalid), so a model sees the same problem whichever way it came.
import {
  limitHint,
  validateOptionsOf,
  validateRequest,
  type RenderRequest,
  type Settings,
} from "../engine/index.ts";
import type { Outcome } from "./service.ts";

/** A checked request or its problem, and the report on the server it names, once there is one. */
type Checked = Outcome<RenderRequest> & { readonly report?: string };

/**
 * The request `request`, checked: at most limits.requestBytes as JSON, and valid against the
 * schemas, its problems named as render.namesInProblems says.
 */
export function checkRequest(request: unknown, settings: Settings): Checked {
  const limit = settings.requestBytes;
  const bytes = Buffer.byteLength(JSON.stringify(request), "utf8");
  if (bytes > limit) {
    return {
      problem: {
        code: "request-too-large",
        detail: `The request has more than ${String(limit)} bytes as JSON, the limit.`,
        hint: limitHint({ ways: ["Send less data"], setting: "limits.requestBytes" }, limit),
      },
    };
  }
  const checked = validateRequest(request, validateOptionsOf(settings));
  const named = checked.report === undefined ? {} : { report: checked.report };
  if (checked.valid) return { value: checked.value, ...named };
  return {
    ...named,
    problem: {
      code: "request-invalid",
      detail: "The request is not a valid render request.",
      errors: checked.errors,
    },
  };
}
