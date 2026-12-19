// A render request from the bytes a caller sent: UTF-8, then JSON, then the schemas. Every
// interface reads a request this way and words what went wrong in its own terms, with the codes
// request-syntax and request-invalid.
import type { RenderRequest } from "./types.ts";
import type { SchemaError } from "./errors.ts";
import type { ValidateOptions } from "./data-checks.ts";
import { validateRequest } from "./validate.ts";

/** A checked request, or why it is none: not JSON in UTF-8, or not valid with every error. */
export type ParsedRequest =
  | { readonly request: RenderRequest }
  | { readonly code: "request-syntax" }
  | { readonly code: "request-invalid"; readonly errors: readonly SchemaError[] };

/**
 * The render request in `bytes`. A parser error says nothing of where or why: its message quotes
 * the text near the error, which may be data. Check only bytes whose size is already bounded.
 */
export function parseRequest(bytes: Uint8Array, options: ValidateOptions = {}): ParsedRequest {
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { code: "request-syntax" };
  }
  const checked = validateRequest(document, options);
  return checked.valid
    ? { request: checked.value }
    : { code: "request-invalid", errors: checked.errors };
}
