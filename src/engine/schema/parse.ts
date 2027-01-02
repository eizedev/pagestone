// A render request from the bytes a caller sent: UTF-8, then JSON, then the schemas. Every
// interface reads a request this way and words what went wrong in its own terms, with the codes
// request-syntax and request-invalid.
import type { RenderRequest } from "./types.ts";
import type { SchemaError } from "./errors.ts";
import type { ValidateOptions } from "./data-checks.ts";
import { syntaxFault, type SyntaxFault } from "./syntax.ts";
import { unreadableText } from "./text-scan.ts";
import { validateRequest } from "./validate.ts";
import { isPlainObject } from "../util/plain-object.ts";

/** A request that does not match the schemas, with every error. */
export type InvalidRequest = {
  readonly code: "request-invalid";
  readonly errors: readonly SchemaError[];
} & NamedReport;

/** Why bytes are no request: not JSON in UTF-8, or not valid, with every error. */
export type RequestFault =
  { readonly code: "request-syntax"; readonly fault: SyntaxFault } | InvalidRequest;

/** The report on the server a request names, once the server has it (Validation). */
interface NamedReport {
  readonly report?: string;
}

/** A checked request, or why it is none. */
export type ParsedRequest = ({ readonly request: RenderRequest } & NamedReport) | RequestFault;

export interface ParseOptions extends ValidateOptions {
  /**
   * Values for the report beside the request's own `values`, such as the command line's: each wins
   * over the request's of the same name. They are checked with the request.
   */
  readonly values?: Readonly<Record<string, unknown>>;
  /** The template to print with, in place of the one the request names. */
  readonly template?: string | undefined;
}

/**
 * The JSON document in `bytes`, not checked against a schema yet. Read only bytes whose size is
 * already bounded; their depth and number of values are counted before they are parsed.
 */
export function parseDocument(bytes: Uint8Array): { readonly document: unknown } | RequestFault {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { code: "request-syntax", fault: { kind: "encoding" } };
  }
  // too deep or too many values: refused before JSON.parse builds them
  const unreadable = unreadableText(text);
  if (unreadable !== undefined) return { code: "request-invalid", errors: [unreadable] };
  try {
    return { document: JSON.parse(text) as unknown };
  } catch (error) {
    return { code: "request-syntax", fault: syntaxFault(text, error) };
  }
}

/** `document` with `values` over its own; anything but an object there stays, for the schema. */
function withValues(document: unknown, values: ParseOptions["values"]): unknown {
  if (values === undefined || !isPlainObject(document)) return document;
  const own = document.values ?? {};
  return isPlainObject(own) ? { ...document, values: { ...own, ...values } } : document;
}

/** The render request in `bytes`, whose size is already bounded, as parseDocument reads it. */
export function parseRequest(bytes: Uint8Array, options: ParseOptions = {}): ParsedRequest {
  const parsed = parseDocument(bytes);
  if ("code" in parsed) return parsed;
  const document = withValues(parsed.document, options.values);
  const { template } = options;
  const chosen = template !== undefined && isPlainObject(document);
  return checkedRequest(chosen ? { ...document, template } : document, options);
}

/** The render request `document`, as parseDocument gives it, checked against the schemas. */
export function checkedRequest(
  document: unknown,
  options: ValidateOptions,
): ({ readonly request: RenderRequest } & NamedReport) | InvalidRequest {
  const checked = validateRequest(document, options);
  const named = checked.report === undefined ? {} : { report: checked.report };
  return checked.valid
    ? { request: checked.value, ...named }
    : { code: "request-invalid", errors: checked.errors, ...named };
}
