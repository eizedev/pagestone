// Validation of the documents a caller sends: a report, design tokens or a whole render request.
// Each returns every error at once, with its path, the keyword of the schema and a hint, or the
// document typed. The validator interprets the schemas and runs no code built from them; it finds
// every schema in the set it was given and never fetches one (decision 0002).
import { Validator } from "@cfworker/json-schema";
import { checkTokens } from "../tokens/check.ts";
import type { TokenGroup } from "../tokens/dtcg.ts";
import type { SchemaError } from "./errors.ts";
import { schemaErrors } from "./errors.ts";
import { LIMITS } from "./limits.ts";
import { REPORT_FILE } from "./report.ts";
import { REQUEST_FILE } from "./request.ts";
import { buildSchemas, SCHEMAS, type SchemaFile } from "./schemas.ts";
import { TOKENS_FILE } from "./tokens.ts";
import type { RenderRequest, Report, TokenDocument } from "./types.ts";

export type Validation<T> = { valid: true; value: T } | { valid: false; errors: SchemaError[] };

const validators = new Map<SchemaFile, Validator>();

/** The validator of one schema, with the others registered for its references. */
function validator(file: SchemaFile): Validator {
  let found = validators.get(file);
  if (found === undefined) {
    // the base of the $id values does not change a result: the schemas refer to each other by name
    const built = buildSchemas();
    found = new Validator(built[file], "2020-12", false);
    for (const [other, schema] of Object.entries(built)) {
      if (other !== file) found.addSchema(schema);
    }
    validators.set(file, found);
  }
  return found;
}

/**
 * Why a document cannot be checked against its schema at all: it nests deeper than LIMITS.depth,
 * holds text that is not well-formed Unicode, or a number that is not finite (JSON.parse reads
 * `1e999` as Infinity). Walked without recursion, so no input overflows the stack.
 */
function unreadable(document: unknown): SchemaError | undefined {
  const stack: [unknown, number][] = [[document, 0]];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const [value, depth] = item;
    if (typeof value === "string" && !value.isWellFormed()) return UNREADABLE.unicode;
    if (typeof value === "number" && !Number.isFinite(value)) return UNREADABLE.number;
    if (typeof value !== "object" || value === null) continue;
    if (depth >= LIMITS.depth) return UNREADABLE.depth;
    for (const [key, inner] of Object.entries(value)) {
      if (!key.isWellFormed()) return UNREADABLE.unicode;
      stack.push([inner, depth + 1]);
    }
  }
  return undefined;
}

const UNREADABLE = {
  depth: {
    path: "",
    schemaPath: "",
    code: "maxDepth",
    message: `The document nests deeper than ${String(LIMITS.depth)} levels.`,
    hint: "Check that the document has the shape its schema describes.",
  },
  unicode: {
    path: "",
    schemaPath: "",
    code: "unicode",
    message: "The document holds text that is not well-formed Unicode.",
    hint: "Send the text as UTF-8 without lone surrogates.",
  },
  number: {
    path: "",
    schemaPath: "",
    code: "number",
    message: "The document holds a number too large for JSON to hold, such as 1e999.",
    hint: "Send each number as a finite value.",
  },
  errors: {
    path: "",
    schemaPath: "",
    code: "maxErrors",
    message: "The document has too many errors to list.",
    hint: "Check one part of it, such as one section, to see its errors.",
  },
} as const;

/** The token checks beyond the schema, for the tree at `at` in the document. */
function tokenErrors(tree: TokenGroup, at: string): SchemaError[] {
  return checkTokens(tree, LIMITS.tokens).map(({ path, code, message, hint }) => ({
    path: [at, ...path].join("/"),
    schemaPath: "",
    code,
    message: `${message}.`,
    hint,
  }));
}

/** At most LIMITS.errors errors, and a last one that counts the rest. */
function capped(errors: SchemaError[]): SchemaError[] {
  if (errors.length <= LIMITS.errors) return errors;
  const rest = errors.length - LIMITS.errors;
  const more = {
    path: "",
    schemaPath: "",
    code: "moreErrors",
    message: `${String(rest)} more errors are not shown.`,
    hint: "Fix the errors above, then check the document again.",
  };
  return [...errors.slice(0, LIMITS.errors), more];
}

/** The token tree of the token document at `at` ("" or "/tokens"), if the document has one. */
function treeAt(document: unknown, at: string): TokenGroup | undefined {
  const tokens = at === "" ? document : (document as { tokens?: unknown } | null)?.tokens;
  const tree = (tokens as { tokens?: unknown } | null | undefined)?.tokens;
  return typeof tree === "object" && tree !== null ? (tree as TokenGroup) : undefined;
}

function check<T>(file: SchemaFile, document: unknown, tokensAt?: string): Validation<T> {
  const refused = unreadable(document);
  if (refused !== undefined) return { valid: false, errors: [refused] };
  let output;
  try {
    output = validator(file).validate(document);
  } catch (error) {
    // the validator gathers the errors of a part by spreading them into an array, which overflows
    // the stack when a document holds more than about a hundred thousand of them
    if (error instanceof RangeError) return { valid: false, errors: [UNREADABLE.errors] };
    throw error;
  }
  const errors = schemaErrors(output.errors, document, { schemas: SCHEMAS, root: file });
  // the token checks need a tree that passed the token schema
  const tree = tokensAt === undefined ? undefined : treeAt(document, tokensAt);
  const at = `${tokensAt ?? ""}/tokens`;
  if (tree !== undefined && !errors.some(({ path }) => path === at || path.startsWith(`${at}/`))) {
    errors.push(...tokenErrors(tree, at));
  }
  if (errors.length > 0) return { valid: false, errors: capped(errors) };
  return { valid: true, value: document as T };
}

/** Checks a report against the report schema. */
export function validateReport(document: unknown): Validation<Report> {
  return check(REPORT_FILE, document);
}

/** Checks a design token document against the token schema and the checks beyond it. */
export function validateTokens(document: unknown): Validation<TokenDocument> {
  return check(TOKENS_FILE, document, "");
}

/** Checks a render request, with its report and its design tokens. */
export function validateRequest(document: unknown): Validation<RenderRequest> {
  return check(REQUEST_FILE, document, "/tokens");
}
