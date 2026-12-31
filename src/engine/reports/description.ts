// A report of the server made from its description, a JSON document: the operator's file (folder.ts)
// and an uploaded one alike. It is checked as far as it can be without values and data.
import type { SchemaError } from "../schema/errors.ts";
import { validateDescription } from "../schema/validate.ts";
import type { OfferedTemplates } from "../templates/folder.ts";
import { brokenNamed, type BrokenEntry } from "../util/operator-folder.ts";
import { isPlainObject } from "../util/plain-object.ts";
import type { StoredReport } from "./stored.ts";

/** The fields that name a data set or a column, `columns` with a list of names; also a chart's `value`. */
const NAMING = new Set(["name", "data", "column", "columns", "category", "x", "y"]);

const isChart = (node: object): boolean => "type" in node && node.type === "chart";

/**
 * Freezes a description, whole, and gives the names in it: the texts of the fields NAMING lists,
 * and every text and key of a pivot's `view`, which names columns in many places. `naming` says
 * whether `node` stands in such a field. Its depth is bounded by the check before.
 * @internal exported for its test, which compares NAMING with the schema
 */
export function sealed(node: unknown, names = new Set<string>(), naming = false, view = false) {
  if (typeof node === "string" && (naming || view)) names.add(node);
  if (typeof node !== "object" || node === null) return names;
  const list = Array.isArray(node);
  // elsewhere a value is a text that prints, such as a key figure's
  const isName = (key: string) => NAMING.has(key) || (key === "value" && isChart(node));
  for (const [key, value] of Object.entries(node) as [string, unknown][]) {
    if (view) names.add(key);
    sealed(value, names, list ? naming : isName(key), view || key === "view");
  }
  Object.freeze(node);
  return names;
}

/** What is wrong with a description that is no report, and the template it names, if any. */
export interface InvalidReport {
  readonly errors: readonly SchemaError[];
  readonly description?: { readonly template?: string };
}

/** The report `name` as `document` describes it, frozen, or every error in the document. */
export function reportFrom(name: string, document: unknown): StoredReport | InvalidReport {
  const result = validateDescription(document);
  if (!result.valid) {
    const template = isPlainObject(document) ? document.template : undefined;
    return {
      errors: result.errors,
      ...(typeof template === "string" && { description: { template } }),
    };
  }
  const description = result.value;
  return Object.freeze({ name, description, names: sealed(description) });
}

/**
 * Every error of `report`, with the one of a template the operator does not offer. A broken template
 * is no error of the report: a request for the report names it.
 */
export function errorsOf(
  report: Partial<InvalidReport>,
  {
    catalogue = {},
    broken,
  }: {
    readonly catalogue?: OfferedTemplates["catalogue"] | undefined;
    readonly broken: OfferedTemplates["broken"];
  },
): readonly SchemaError[] {
  const { errors = [], description: { template } = {} } = report;
  if (template === undefined || Object.hasOwn(catalogue, template)) return errors;
  if (brokenNamed(broken, template) !== undefined) return errors;
  const message = "No template of this name.";
  const hint = `Use one of: ${Object.keys(catalogue).join(", ")}.`;
  return [
    ...errors,
    { path: "/template", schemaPath: "", code: "template-unknown", message, hint },
  ];
}

/** `errors` as the problems of a broken entry. */
export const problemsIn = (errors: readonly SchemaError[]): BrokenEntry["problems"] =>
  errors.map(({ path, message, hint }) => ({
    path,
    message: hint === "" ? message : `${message} ${hint}`,
  }));
