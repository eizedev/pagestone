// A render request from the bytes a caller sent: UTF-8, then JSON, then the schemas. Every
// interface reads a request this way and words what went wrong in its own terms, with the codes
// request-syntax and request-invalid.
import type { RenderRequest } from "./types.ts";
import type { SchemaError } from "./errors.ts";
import type { ValidateOptions } from "./data-checks.ts";
import { syntaxFault, type SyntaxFault } from "./syntax.ts";
import { unreadableText } from "./text-scan.ts";
import { validateRequest } from "./validate.ts";

/** A checked request, or why it is none: not JSON in UTF-8, or not valid with every error. */
export type ParsedRequest =
  | { readonly request: RenderRequest }
  | { readonly code: "request-syntax"; readonly fault: SyntaxFault }
  | { readonly code: "request-invalid"; readonly errors: readonly SchemaError[] };

/**
 * The render request in `bytes`. Check only bytes whose size is already bounded; their depth and
 * number of values are counted before they are parsed.
 */
export function parseRequest(bytes: Uint8Array, options: ValidateOptions = {}): ParsedRequest {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { code: "request-syntax", fault: { kind: "encoding" } };
  }
  // too deep or too many values: refused before JSON.parse builds them
  const unreadable = unreadableText(text);
  if (unreadable !== undefined) return { code: "request-invalid", errors: [unreadable] };
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    return { code: "request-syntax", fault: syntaxFault(text, error) };
  }
  const checked = validateRequest(document, options);
  return checked.valid
    ? { request: checked.value }
    : { code: "request-invalid", errors: checked.errors };
}
