// The render request a tool takes, checked the same way over stdio and HTTP: its size against
// limits.requestBytes as JSON in UTF-8, then the schemas. Its codes are those REST answers with
// (request-too-large, request-invalid), so a model sees the same problem whichever way it came.
import { validateRequest, type RenderRequest } from "../engine/index.ts";
import type { Outcome } from "./service.ts";

/** The request `request`, checked: at most `limit` bytes as JSON, and valid against the schemas. */
export function checkRequest(request: unknown, limit: number): Outcome<RenderRequest> {
  const bytes = Buffer.byteLength(JSON.stringify(request), "utf8");
  if (bytes > limit) {
    return {
      problem: {
        code: "request-too-large",
        detail: `The request has more than ${String(limit)} bytes as JSON, the limit.`,
        hint: "Send less data, or ask the operator to raise limits.requestBytes.",
      },
    };
  }
  const checked = validateRequest(request);
  if (checked.valid) return { value: checked.value };
  return {
    problem: {
      code: "request-invalid",
      detail: "The request is not a valid render request.",
      errors: checked.errors,
    },
  };
}

/** What validate_report answers on every host: valid, or the problem of checkRequest. */
export function validated(request: unknown, limit: number): Promise<Outcome<{ valid: true }>> {
  const checked = checkRequest(request, limit);
  return Promise.resolve("problem" in checked ? checked : { value: { valid: true } });
}
