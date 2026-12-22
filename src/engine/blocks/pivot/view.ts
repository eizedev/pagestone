// The view of a pivot block, checked by pivotkit-core's own normalize() under its limits for a view
// from outside (outsideLimits). A view is user input: it holds names only, which pivotkit resolves
// against the data's columns and never evaluates. normalize() leaves out what it cannot use and says
// so in an issue; Pagestone prints no pivot of what is left, since it would show other numbers than
// the view asks for. Every issue of the severity "error" fails the block. A warning, such as an item
// that matches only by case, prints: pivotkit uses the view as it is.
import { normalize, type Encoded, type Issue, type Limits, type View } from "pivotkit-core";
import { nameColumns } from "../../problem-names.ts";
import { BlockError } from "../limits.ts";

/** An issue of a view: pivotkit's code and where it is in the block, as a JSON Pointer. */
export interface ViewIssue {
  readonly code: string;
  readonly path: string;
}

/**
 * A view pivotkit-core cannot compute as it is. `path` and `code` are those of the first issue;
 * `issues` lists every error issue, as pivotkit's code and a JSON Pointer into the block, and into
 * the report once the block's place is in front. Neither holds pivotkit's message or its details,
 * which name columns of the data.
 */
export class PivotViewError extends BlockError {
  /** Relative to the block until placeIn() puts the block's place in front. */
  issues: readonly ViewIssue[];

  constructor(issues: readonly ViewIssue[]) {
    const first = issues[0] ?? { code: "notView", path: "/view" };
    const more = issues.length > 1 ? ` and ${String(issues.length - 1)} more` : "";
    super(
      "block-view",
      `The view is not one pivotkit can compute as it is: the issue ${first.code}${more}.`,
      first.path,
    );
    this.name = "PivotViewError";
    this.issues = issues;
  }

  override placeIn(place: string): void {
    super.placeIn(place);
    this.issues = this.issues.map(({ code, path }) => ({ code, path: place + path }));
  }
}

/** A step of a JSON Pointer, with `~` and `/` escaped (RFC 6901). */
const escapeStep = (step: string): string => step.replaceAll("~", "~0").replaceAll("/", "~1");

/** A path of pivotkit's, such as `filters[0].items`, as a JSON Pointer under /view. */
function viewPointer(path: string): string {
  const steps = path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter((step) => step !== "");
  return ["/view", ...steps.map(escapeStep)].join("/");
}

/**
 * The place of an error issue. An unknown key is an error only at the top of a view (inside a part
 * it is a warning), and its path is the key as written, dots and brackets included, cut at 100
 * characters by pivotkit.
 */
const placeOf = (issue: Issue): string =>
  issue.code === "unknownKey" ? `/view/${escapeStep(issue.path)}` : viewPointer(issue.path);

/** The issues of the severity "error": pivotkit prints a view with only warnings. */
const severe = (issues: readonly Issue[]) => issues.filter((issue) => issue.severity !== "warning");

/** The issues of the severity "error", as ViewIssues; pivotkit gives every issue a code. */
export function errorsOf(issues: readonly Issue[]): ViewIssue[] {
  return severe(issues).map((issue) => ({ code: issue.code ?? "unknown", path: placeOf(issue) }));
}

/**
 * The view normalised against the data, or a PivotViewError with its error issues. Its hint is
 * `columnAdvice`, the table's, when the view names a field the data does not have.
 */
export function checkedView(
  input: unknown,
  data: Encoded,
  limits: Partial<Limits>,
  columnAdvice?: string,
): View {
  const { view, issues } = normalize(input, data, { limits });
  const errors = errorsOf(issues);
  if (errors.length > 0) {
    const error = new PivotViewError(errors);
    if (columnAdvice !== undefined && errors.some(({ code }) => code === "unknownField")) {
      error.hint = columnAdvice;
    }
    throw nameColumns(error, ...fieldsOf(issues));
  }
  return view;
}

/** The fields the error issues name, which only render.namesInProblems lets a message show. */
function fieldsOf(issues: readonly Issue[]): string[] {
  return severe(issues).flatMap(({ params }) =>
    typeof params?.field === "string" ? [params.field] : [],
  );
}
