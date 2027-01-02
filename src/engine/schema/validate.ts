// Validation of the documents a caller sends: a report, design tokens or a whole render request.
// Each returns every error at once, with its path, the keyword of the schema and a hint, or the
// document typed. The validator interprets the schemas and runs no code built from them; it finds
// every schema in the set it was given and never fetches one (decision 0002).
import { Validator } from "@cfworker/json-schema";
import { checkTokens } from "../tokens/check.ts";
import { dataErrors, type ValidateOptions } from "./data-checks.ts";
import { localeErrors } from "./locale-checks.ts";
import { choiceConflicts, declaredErrors, valueErrors } from "../values/check.ts";
import {
  dataUnknown,
  describedRequest,
  fixedErrors,
  namesReport,
  reportAsText,
  storedReport,
  brokenReport,
  unknownReport,
  versionUnknown,
  versionWithoutName,
} from "../reports/stored.ts";
import { brokenNamed } from "../util/operator-folder.ts";
import { undeclaredPlaceholders } from "../reports/placeholders.ts";
import type { TokenGroup } from "../tokens/dtcg.ts";
import { isPlainObject } from "../util/plain-object.ts";
import type { SchemaError } from "./errors.ts";
import { schemaErrors } from "./errors.ts";
import { ErrorList, type AddError } from "./error-list.ts";
import { LIMITS } from "./limits.ts";
import { REPORT_FILE } from "./report.ts";
import { LARGEST, unreadable, unreadableName, UNREADABLE } from "./readable.ts";
import { REQUEST_FILE } from "./request.ts";
import { DESCRIPTION_FILE } from "./description.ts";
import {
  buildSchemas,
  DEFAULT_SCHEMA_BASE,
  DESCRIPTION_SCHEMA,
  SCHEMAS,
  type SchemaFile,
} from "./schemas.ts";
import { TOKENS_FILE } from "./tokens.ts";
import type {
  RenderRequest,
  Report,
  ReportDescription,
  SentRequest,
  TokenDocument,
} from "./types.ts";

/**
 * A document that passed, or every error in it. `report` is the name of the report on the server
 * that a request names, once the server has it: also of one that failed, for the log.
 */
export type Validation<T> = (
  { valid: true; value: T } | { valid: false; errors: SchemaError[] }
) & { report?: string };

/** The file of a schema a document is checked against: a caller's, or the operator's description. */
type CheckedFile = SchemaFile | typeof DESCRIPTION_FILE;

const ALL_SCHEMAS: Readonly<Record<CheckedFile, object>> = { ...SCHEMAS, ...DESCRIPTION_SCHEMA };

const validators = new Map<CheckedFile, Validator>();

/** The validator of one schema, with the others registered for its references. */
function validator(file: CheckedFile): Validator {
  let found = validators.get(file);
  if (found === undefined) {
    // the base of the $id values does not change a result: the schemas refer to each other by name
    const [description] = Object.values(structuredClone(DESCRIPTION_SCHEMA)) as [{ $id: string }];
    description.$id = new URL(DESCRIPTION_FILE, DEFAULT_SCHEMA_BASE).href;
    const built = { ...buildSchemas(), [DESCRIPTION_FILE]: description };
    found = new Validator(built[file], "2020-12", false);
    for (const [other, schema] of Object.entries(built)) {
      if (other !== file) found.addSchema(schema);
    }
    validators.set(file, found);
  }
  return found;
}

/** The token checks beyond the schema, for the tree at `at` in the document, over the operator's design. */
function tokenErrors(
  tree: TokenGroup,
  at: string,
  design: TokenDocument | undefined,
): SchemaError[] {
  return checkTokens(tree, LIMITS.tokens, design?.tokens).map(({ path, code, message, hint }) => ({
    path: [at, ...path].join("/"),
    schemaPath: "",
    code,
    message: `${message}.`,
    hint,
  }));
}

/** The token tree of the token document at `at` ("" or "/tokens"), if the document has one. */
function treeAt(document: unknown, at: string): TokenGroup | undefined {
  const tokens = at === "" ? document : (document as { tokens?: unknown } | null)?.tokens;
  const tree = (tokens as { tokens?: unknown } | null | undefined)?.tokens;
  return typeof tree === "object" && tree !== null ? (tree as TokenGroup) : undefined;
}

/**
 * A check beyond the schema: the part of the document it needs to have passed (`at`, "" for the
 * whole document, errors of earlier checks included), and what adds the errors it finds there.
 */
interface Beyond {
  at: string;
  run: (document: unknown, add: AddError) => void;
}

/** The checks beyond the schema of a document, in the order their errors are reported. */
function checksBeyond(
  file: CheckedFile,
  tokensAt: string | undefined,
  options: ValidateOptions,
): Beyond[] {
  const checks: Beyond[] = [];
  if (tokensAt !== undefined) {
    const at = `${tokensAt}/tokens`;
    const run = (document: unknown, add: AddError) => {
      const tree = treeAt(document, tokensAt);
      if (tree !== undefined) tokenErrors(tree, at, options.design).forEach(add);
    };
    checks.push({ at, run });
  }
  if (file === REQUEST_FILE || file === DESCRIPTION_FILE) {
    const report = file === REQUEST_FILE ? valueErrors : describedErrors;
    const source = file === REQUEST_FILE ? "request" : "description";
    checks.push(
      {
        at: "/locale",
        run: (document, add) => {
          localeErrors(document as RenderRequest, source).forEach(add);
        },
      },
      {
        at: "",
        // a request that names its report is checked again with it (checkNamed)
        run: (document, add) => {
          if (namesReport(document)) return;
          dataErrors(document as RenderRequest, options, source).forEach(add);
          report(document as RenderRequest, options, add);
        },
      },
    );
  }
  return checks;
}

/** The errors of a description's named values, as far as they show without any value. */
function describedErrors(
  { report }: Pick<RenderRequest, "report">,
  options: ValidateOptions,
  add: AddError,
): void {
  let declared = 0;
  const inReport: AddError = (error) => {
    add({ ...error, path: `/report${error.path}` });
  };
  const addDeclared: AddError = (error) => {
    declared += 1;
    inReport(error);
  };
  undeclaredPlaceholders(report).forEach(addDeclared);
  declaredErrors(report, options, addDeclared);
  if (declared === 0) choiceConflicts(report).forEach(inReport);
}

function check<T>(
  file: CheckedFile,
  document: unknown,
  tokensAt?: string,
  options: ValidateOptions = {},
): Validation<T> {
  const refused = unreadable(document, file === REQUEST_FILE);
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
  const found = schemaErrors(output.errors, document, { schemas: ALL_SCHEMAS, root: file });
  const errors = new ErrorList();
  found.forEach(errors.add);
  for (const { at, run } of checksBeyond(file, tokensAt, options)) {
    // an error in the part a check needs, inside it or around it, holds it back; a check of the
    // whole document ("") waits for no error at all
    const blocked =
      at === ""
        ? errors.count > 0
        : found.some(
            ({ path }) => path === at || path.startsWith(`${at}/`) || at.startsWith(`${path}/`),
          );
    if (!blocked) run(document, errors.add);
  }
  if (errors.count > 0) return { valid: false, errors: errors.list() };
  return { valid: true, value: document as T };
}

/** Checks a report against the report schema. */
export function validateReport(document: unknown): Validation<Report> {
  return check(REPORT_FILE, document);
}

/**
 * Checks a design token document against the token schema and the checks beyond it, as it prints over
 * the design `below`, checked before.
 */
export function validateTokens(
  document: unknown,
  below?: TokenDocument,
): Validation<TokenDocument> {
  return check(TOKENS_FILE, document, "", below === undefined ? {} : { design: below });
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
  if (namesReport(document)) return checkNamed(document, options);
  if (isPlainObject(document) && document.reportVersion !== undefined) {
    return { valid: false, errors: [versionWithoutName()] };
  }
  return check(REQUEST_FILE, document, "/tokens", options);
}

/**
 * Checks a request that names its report, first on its own, then as the whole request it stands
 * for (reports/stored.ts), which it gives back. A path then points into that request.
 */
function checkNamed(
  document: SentRequest & { report: string },
  options: ValidateOptions,
): Validation<RenderRequest> {
  const asText = reportAsText(document);
  if (asText !== undefined) return { valid: false, errors: [asText] };
  const stored = storedReport(options.reports, document.report);
  // a broken one the server still has in its last good state renders as that
  const broken = stored === undefined && brokenNamed(options.broken ?? [], document.report);
  if (broken) {
    // the log names the report only where the name is the operator's, not the caller's
    const { name } = broken;
    return {
      valid: false,
      errors: brokenReport(broken),
      ...(name !== undefined && { report: name }),
    };
  }
  // before the schema: what may not be sent at all is not also checked for its form
  const fixed = fixedErrors(document);
  const known = stored === undefined ? {} : { report: stored.name };
  if (fixed.length > 0) return { valid: false, errors: fixed, ...known };
  const sent = check<SentRequest>(REQUEST_FILE, document, undefined, options);
  if (!sent.valid) return { ...sent, ...known };
  if (stored === undefined) return { valid: false, errors: [unknownReport()] };
  const version = versionUnknown(sent.value, stored);
  if (version !== undefined) return { valid: false, errors: [version], ...known };
  const strange = dataUnknown(sent.value, stored, options.namesInProblems);
  if (strange.length > 0) return { valid: false, errors: strange, ...known };
  // what is left to name is the description's own: its data sets and its values
  const named = { ...options, namesInProblems: true, onServer: true };
  const whole = describedRequest(sent.value, stored);
  return { ...check<RenderRequest>(REQUEST_FILE, whole, "/tokens", named), ...known };
}

/** Checks a report description, whose problems the operator reads, so they name what they mean. */
export function validateDescription(document: unknown): Validation<ReportDescription> {
  return check(DESCRIPTION_FILE, document, "/tokens", { namesInProblems: true });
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
  const errors = new ErrorList();
  schemaErrors(output.errors, document, set).forEach(errors.add);
  return { valid: false, errors: errors.list() };
}
