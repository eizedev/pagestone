// A render request from the bytes a caller sent: UTF-8, then JSON, then the schemas. Every
// interface reads a request this way and words what went wrong in its own terms, with the codes
// request-syntax and request-invalid.
import type { RenderRequest } from "./types.ts";
import type { SchemaError } from "./errors.ts";
import type { ValidateOptions } from "./data-checks.ts";
import { unreadableText } from "./text-scan.ts";
import { validateRequest } from "./validate.ts";

/** Where a text stops being JSON, both counted from 1. */
export interface TextPlace {
  readonly line: number;
  readonly column: number;
}

/** A checked request, or why it is none: not JSON in UTF-8, or not valid with every error. */
export type ParsedRequest =
  | { readonly request: RenderRequest }
  | { readonly code: "request-syntax"; readonly at?: TextPlace }
  | { readonly code: "request-invalid"; readonly errors: readonly SchemaError[] };

/**
 * The place the parser's `error` ends with, if it names one. Nothing else of its message is used:
 * it may quote the text near the error, which can be data. The parser names no place for a
 * character it did not expect, such as a comma before a closing bracket, or for a text that ends
 * too early.
 */
function placeOf(error: unknown): TextPlace | undefined {
  const message = error instanceof Error ? error.message : "";
  const [, line, column] = / at position \d+ \(line (\d+) column (\d+)\)$/.exec(message) ?? [];
  return line === undefined ? undefined : { line: Number(line), column: Number(column) };
}

/** The message and hint of request-syntax: `subject`, such as the file's name, is not JSON. */
export function notJson(subject: string, at?: TextPlace): { message: string; hint: string } {
  if (at === undefined) {
    return {
      message: `${subject} is not JSON in UTF-8.`,
      hint: "Check it with a JSON tool, such as jq.",
    };
  }
  return {
    message: `${subject} is not JSON: the error is at line ${String(at.line)}, column ${String(at.column)}.`,
    hint: "Check that place and what stands before it, such as a comma too many or a missing one.",
  };
}

/**
 * The render request in `bytes`. A text that is no JSON says where, if the parser does, and quotes
 * nothing. Check only bytes whose size is already bounded; their
 * depth and number of values are counted before they are parsed.
 */
export function parseRequest(bytes: Uint8Array, options: ValidateOptions = {}): ParsedRequest {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { code: "request-syntax" };
  }
  // too deep or too many values: refused before JSON.parse builds them
  const unreadable = unreadableText(text);
  if (unreadable !== undefined) return { code: "request-invalid", errors: [unreadable] };
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    const at = placeOf(error);
    return { code: "request-syntax", ...(at === undefined ? {} : { at }) };
  }
  const checked = validateRequest(document, options);
  return checked.valid
    ? { request: checked.value }
    : { code: "request-invalid", errors: checked.errors };
}
