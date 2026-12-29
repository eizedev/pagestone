// Validation of the documents a caller sends: a report, design tokens or a whole render request.
// Each returns every error at once, with its path, the keyword of the schema and a hint, or the
// document typed. The validator interprets the schemas and runs no code built from them; it finds
// every schema in the set it was given and never fetches one (decision 0002).
import { Validator } from "@cfworker/json-schema";
import { checkTokens } from "../tokens/check.ts";
import { dataErrors, type ValidateOptions } from "./data-checks.ts";
import { localeErrors } from "./locale-checks.ts";
import { valueErrors } from "../values/check.ts";
import type { TokenGroup } from "../tokens/dtcg.ts";
import type { SchemaError } from "./errors.ts";
import { schemaErrors } from "./errors.ts";
import { escape } from "./locate.ts";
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
 * The largest list, text and object any schema allows: anything larger is refused unread. A test
 * checks that no schema allows more. Texts are measured in UTF-16 units, the schemas in characters,
 * so the text bound is twice the longest text.
 * @internal exported for its tests
 */
export const LARGEST = {
  list: Math.max(
    LIMITS.sections,
    LIMITS.blocks,
    LIMITS.fontNames,
    LIMITS.columns,
    LIMITS.dataSets,
    LIMITS.lineItems,
  ),
  text: 2 * Math.max(LIMITS.text, LIMITS.address),
  // a group's tokens and groups, and its $type and $description; also the most fields
  // validateWith reads, such as an MCP tool's arguments
  fields: LIMITS.tokensPerGroup + 2,
  name: LIMITS.name,
};

/**
 * Where a request holds a data set's content: one text of any length, which the data readers
 * limit by its bytes (data/sets.ts). Only this place, by its exact path: other fields named
 * `content`, such as a text block's, keep the text limit.
 */
const DATA_CONTENT = /^\/data\/\d+\/content$/;

/**
 * Where a report holds a block's `content`, or a cover's logo's, in a report or in a request's
 * report, also of a block in a column of a columns block: an image's base64 or a drawing, which
 * the renderer limits by the operator's setting (blocks/image/image.ts), or a text block's text,
 * which its schema limits.
 */
const BLOCK_CONTENT =
  /^(?:\/report)?\/sections\/\d+\/blocks\/\d+(?:\/columns\/\d+\/blocks\/\d+)?(?:\/logo)?\/content$/;

/**
 * Where a report holds a pivot's view, in a report or in a request's report, also of a block in a
 * column of a columns block. Only a pivot has a `view`; the schema leaves its content open.
 */
const PIVOT_VIEW =
  /^(?:\/report)?\/sections\/\d+\/blocks\/\d+(?:\/columns\/\d+\/blocks\/\d+)?\/view(?:\/|$)/;

/** A field name no schema has: with a control or formatting character, such as a line break. */
const FOREIGN_NAME = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * Why a document cannot be checked against its schema at all, before the validator spends memory
 * on it: it nests deeper than LIMITS.depth; holds text that is not well-formed Unicode or a number
 * that is not finite (JSON.parse reads `1e999` as Infinity); holds more than LIMITS.values values,
 * or a list, a text or an object larger than any schema allows, except a data set's or a block's
 * content, each with its limit in the message; or a field name no schema has. Field names are
 * checked before they become part of a path, so an error never echoes a long or control-laden
 * name. Walked without recursion, so no input overflows the stack.
 */
function unreadable(document: unknown, file: SchemaFile): SchemaError | undefined {
  const stack: [unknown, number, string][] = [[document, 0, ""]];
  let count = 0;
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const [value, depth, path] = item;
    if (++count > LIMITS.values) return UNREADABLE.values;
    const refused = unreadableValue(value, depth, textBound(file, path));
    if (refused !== undefined) return withViewHint(refused, path);
    if (typeof value !== "object" || value === null) continue;
    for (const [key, inner] of Object.entries(value)) {
      const name = unreadableName(key);
      if (name !== undefined) return { ...name, path };
      stack.push([inner, depth + 1, `${path}/${escape(key)}`]);
    }
  }
  return undefined;
}

/** A pre-check error at `path`, with the hint for a pivot's view where it lies in one. */
function withViewHint(refused: SchemaError, path: string): SchemaError {
  const inView = refused.code === "maxSize" && PIVOT_VIEW.test(path);
  return { ...refused, path, ...(inView ? { hint: SMALLER_IN_VIEW } : {}) };
}

/** Why a field name cannot become part of a path: not well-formed Unicode, too long or foreign. */
function unreadableName(key: string): SchemaError | undefined {
  if (!key.isWellFormed()) return UNREADABLE.unicode;
  // in characters, as the schemas count; the first test spares the count for short names
  const long = key.length > LARGEST.name && Array.from(key).length > LARGEST.name;
  return long || FOREIGN_NAME.test(key) ? UNREADABLE.name : undefined;
}

/**
 * The longest text the pre-check lets through at `path`, in UTF-16 units: any at a data set's or a
 * block's content, which the size of a request bounds.
 */
function textBound(file: SchemaFile, path: string): number {
  if (file === REQUEST_FILE && DATA_CONTENT.test(path)) return Number.POSITIVE_INFINITY;
  return BLOCK_CONTENT.test(path) ? Number.POSITIVE_INFINITY : LARGEST.text;
}

/** Why one value cannot be checked, its contents aside; `bound` is the longest text at its place. */
function unreadableValue(value: unknown, depth: number, bound: number): SchemaError | undefined {
  if (typeof value === "string") {
    if (!value.isWellFormed()) return UNREADABLE.unicode;
    return value.length > bound ? UNREADABLE.text : undefined;
  }
  if (typeof value === "number") return Number.isFinite(value) ? undefined : UNREADABLE.number;
  if (typeof value !== "object" || value === null) return undefined;
  if (depth >= LIMITS.depth) return UNREADABLE.depth;
  if (Array.isArray(value)) return value.length > LARGEST.list ? UNREADABLE.list : undefined;
  return Object.keys(value).length > LARGEST.fields ? UNREADABLE.object : undefined;
}

/** Why a document cannot be checked at all, one error for each reason. */
type Unreadable =
  "depth" | "unicode" | "number" | "list" | "object" | "text" | "values" | "name" | "errors";

/** What to do about a part larger than any part of a document may be (`maxSize`). */
const SMALLER = "Send a smaller part.";

/**
 * The hint of `maxSize` inside a pivot's `view`: the schema leaves the view open, and pivotkit
 * allows more, so a caller does not expect the document's limit there.
 */
const SMALLER_IN_VIEW =
  "This limit holds inside a pivot's view too, such as for the items of a filter. Send a smaller part.";

/** The errors of a document too large, too deep or too broken to check; text-scan.ts shares them. */
export const UNREADABLE: Readonly<Record<Unreadable, Readonly<SchemaError>>> = {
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
  list: {
    path: "",
    schemaPath: "",
    code: "maxSize",
    message: `Is a list of more than ${String(LARGEST.list)} items, the most any list in a document may hold.`,
    hint: SMALLER,
  },
  object: {
    path: "",
    schemaPath: "",
    code: "maxSize",
    message: `Is an object of more than ${String(LARGEST.fields)} fields, the most any object in a document may hold.`,
    hint: SMALLER,
  },
  text: {
    path: "",
    schemaPath: "",
    code: "maxSize",
    message: `Is a text of more than ${String(LARGEST.text)} UTF-16 units, the most any text in a document may hold.`,
    hint: SMALLER,
  },
  values: {
    path: "",
    schemaPath: "",
    code: "maxValues",
    message: `The document holds more than ${String(LIMITS.values)} values: objects, lists, texts and numbers.`,
    hint: "Send fewer blocks or tokens, or split the report into several.",
  },
  name: {
    path: "",
    schemaPath: "",
    code: "fieldName",
    message: `Holds a field name no schema has: longer than ${String(LIMITS.name)} characters, or with a control character.`,
    hint: "Check the field names against the schema.",
  },
  errors: {
    path: "",
    schemaPath: "",
    code: "maxErrors",
    message: "The document has too many errors to list.",
    hint: "Check one part of it, such as one section, to see its errors.",
  },
};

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

/**
 * A check beyond the schema: the part of the document it needs to have passed (`at`, "" for the
 * whole document, errors of earlier checks included), and the errors it finds there.
 */
interface Beyond {
  at: string;
  run: (document: unknown) => SchemaError[];
}

/** The checks beyond the schema of a document, in the order their errors are reported. */
function checksBeyond(
  file: SchemaFile,
  tokensAt: string | undefined,
  options: ValidateOptions,
): Beyond[] {
  const checks: Beyond[] = [];
  if (tokensAt !== undefined) {
    const at = `${tokensAt}/tokens`;
    const run = (document: unknown) => {
      const tree = treeAt(document, tokensAt);
      return tree === undefined ? [] : tokenErrors(tree, at);
    };
    checks.push({ at, run });
  }
  if (file === REQUEST_FILE) {
    checks.push(
      { at: "/locale", run: (document) => localeErrors(document as RenderRequest) },
      {
        at: "",
        run: (document) => [
          ...dataErrors(document as RenderRequest, options),
          ...valueErrors(document as RenderRequest, options),
        ],
      },
    );
  }
  return checks;
}

function check<T>(
  file: SchemaFile,
  document: unknown,
  tokensAt?: string,
  options: ValidateOptions = {},
): Validation<T> {
  const refused = unreadable(document, file);
  if (refused !== undefined) return { valid: false, errors: [refused] };
  let output;
  try {
    output = validator(file).validate(document);
  } catch (error) {
    // the validator gathers the errors of a part by spreading them into an array, which overflows
    // the stack when a document holds more than about a hundred thousand of them
    if (error instanceof RangeError && /call stack/i.test(error.message)) {
      return { valid: false, errors: [UNREADABLE.errors] };
    }
    throw error;
  }
  const errors = schemaErrors(output.errors, document, { schemas: SCHEMAS, root: file });
  for (const { at, run } of checksBeyond(file, tokensAt, options)) {
    // an error in the part a check needs, inside it or around it, holds it back; a check of the
    // whole document ("") waits for no error at all
    const blocked = errors.some(
      ({ path }) =>
        at === "" || path === at || path.startsWith(`${at}/`) || at.startsWith(`${path}/`),
    );
    if (!blocked) errors.push(...run(document));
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

/**
 * Checks a render request, with its report, its design tokens, its data sets and its locale. A
 * data set's inline content has no length limit here: the data limits bound it when it is read
 * (data/sets.ts). Check only a request whose size is already bounded (REQUEST_BYTES).
 */
export function validateRequest(
  document: unknown,
  options: ValidateOptions = {},
): Validation<RenderRequest> {
  return check(REQUEST_FILE, document, "/tokens", options);
}

const ownValidators = new WeakMap<object, Validator>();

/**
 * Checks a document against `schema`, a schema of one object that refers to no other, such as the
 * arguments of an MCP tool: every error with its path, its keyword and a hint, as for the
 * documents above. `name` stands for the schema in each error's schemaPath. Its fields' names and
 * their number are checked first, as unreadable() checks them, so no error echoes a long or
 * control-laden name. Values below the top are not pre-checked: the schema must not walk into
 * them, and whoever reads one bounds it, as validateRequest bounds a tool's request.
 */
export function validateWith<T>(schema: object, name: string, document: unknown): Validation<T> {
  const names = typeof document === "object" && document !== null ? Object.keys(document) : [];
  if (names.length > LARGEST.fields) return { valid: false, errors: [UNREADABLE.object] };
  for (const key of names) {
    const refused = unreadableName(key);
    if (refused !== undefined) return { valid: false, errors: [refused] };
  }
  let found = ownValidators.get(schema);
  if (found === undefined) {
    found = new Validator(schema, "2020-12", false);
    ownValidators.set(schema, found);
  }
  const output = found.validate(document);
  if (output.valid) return { valid: true, value: document as T };
  const set = { schemas: { [name]: schema }, root: name };
  return { valid: false, errors: capped(schemaErrors(output.errors, document, set)) };
}
