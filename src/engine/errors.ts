// What a caller is told about an error the engine raised: its code, its message and, where known,
// the place in the request. The command line prints it, and the REST API's Problem Details carry
// the same codes and paths (src/server/problem.ts). Only the engine's own error classes are described: their
// messages hold no value from the data and no path of the machine. Any other error, such as a
// file system error with its path, is no answer for a caller and stays undescribed. Where a docs
// page explains what to do, the problem links it under the operator's docs base (branding.ts).
import { BlockError } from "./blocks/limits.ts";
import { PivotViewError, type ViewIssue } from "./blocks/pivot/view.ts";
import { DEFAULT_BRANDING, docsLink, type Branding } from "./branding.ts";
import { ReportTooLargeError, type BudgetSetting } from "./budget.ts";
import { ChartDesignError, ChartError } from "./charts/limits.ts";
import { DataError } from "./data/errors.ts";
import { DiagramDesignError, DiagramError } from "./diagram/errors.ts";
import { JobTimeoutError, type JobStep } from "./job.ts";
import { LocaleError } from "./locale/errors.ts";
import { PdfEngineError, type PdfEngineErrorCode } from "./pdf/pdf-engine.ts";
import { TemplateError } from "./templates/limits.ts";
import { TextLimitError } from "./text/limits.ts";
import { FilledReportError } from "./values/fill.ts";
import { RenderWarningsError, type RenderWarning } from "./warnings.ts";
import { CODES, withCodeDocs, type Code } from "./codes/index.ts";
import { namesWithheld } from "./problem-names.ts";
import type { SchemaError } from "./schema/errors.ts";
import type { RenderRequest } from "./schema/types.ts";
import { variableOf } from "./settings/define.ts";
import { limitHint, metHint, type HintReader } from "./settings/raise.ts";

/** An engine error as a caller sees it. */
export interface EngineProblem {
  /** The error's code, as the engine's error classes and the docs pages name it. */
  readonly code: Code;
  readonly message: string;
  /** What to do, for a limit, a column no data set has and a token of a design, in words for the reader. */
  readonly hint?: string;
  /** Where in the request, as a JSON Pointer (RFC 6901), when the error knows it. */
  readonly path?: string;
  /** For `report-too-large`: the limit of the print budget the report is over (budget.ts). */
  readonly budget?: BudgetProblem;
  /**
   * The docs page that says what to do, when docs links are on: the page of the fix for the
   * print engine's browser-launch, browser-sandbox and browser-unsafe, else the code's entry on
   * the reference page.
   */
  readonly docs?: string;
  /**
   * For `block-view`: every issue pivotkit found in the view, as its code and its place in the
   * request. pivotkit's messages are left out: they name columns of the data, which only the
   * message names with render.namesInProblems (problem-names.ts).
   */
  readonly issues?: readonly ViewIssue[];
  /** For `request-invalid`: every error of the report once its named values are filled in. */
  readonly errors?: readonly SchemaError[];
  /** For `job-timeout`: the step that was running when the time ran out. */
  readonly step?: JobStep;
  /** For `render-warnings`: the warnings the render stopped on (warnings.ts). */
  readonly warnings?: readonly RenderWarning[];
}

/** Which limit of the print budget a report is over, and by how much. */
export interface BudgetProblem {
  /** The setting an operator raises, such as `printedCells`. */
  readonly setting: BudgetSetting;
  /** Its value. */
  readonly limit: number;
  /** What was counted when the count went over it: at least this many. */
  readonly counted: number;
}

/** The docs page of each code whose fix is the operator's: the host must allow the browser. */
const DOCS_PAGES: Readonly<Partial<Record<PdfEngineErrorCode, string>>> = {
  "browser-launch": "concepts/printing/",
  "browser-sandbox": "concepts/printing/#the-sandbox",
  "browser-unsafe": "concepts/printing/#the-sandbox",
};

/** The place of the design a request sends. */
const SENT_DESIGN = "/template/design";

/** Whether `error` refuses a token of a design, the operator's or one sent with the request. */
const isDesignError = (error: unknown): error is ChartDesignError | DiagramDesignError =>
  error instanceof ChartDesignError || error instanceof DiagramDesignError;

/** Gives the error of a token that `request` sent in its design the token's place in the request. */
export function placeInRequest(error: unknown, { template }: RenderRequest): void {
  if (!isDesignError(error) || typeof template !== "object" || error.path === "") return;
  let node: unknown = template.design;
  for (const name of error.path.split("/").slice(1)) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, name)) return;
    node = (node as Record<string, unknown>)[name];
  }
  error.path = SENT_DESIGN + error.path;
}

/** A problem at `path` in the request, or without a path where it is "". */
function atPath(code: Code, message: string, path: string) {
  return path === "" ? ({ code, message } as const) : ({ code, message, path } as const);
}

/** The path in the request of a place in the report, or "" for none. */
const inReport = (path: string) => (path === "" ? "" : `/report${path}`);

/**
 * The problem an engine error describes, with a path into the request where the error knows one:
 * the data set, or the place of a block in the report, prefixed with `/report`.
 * Undefined for any other error. Every problem links a docs page under `branding`'s docs base: the
 * page of the fix for a problem of the PDF engine that has one, else its code's entry (codes/).
 * A hint is written for `reader`: only an operator is told how to set a setting.
 */
export function describeError(
  error: unknown,
  branding: Branding = DEFAULT_BRANDING,
  reader: HintReader = "caller",
): EngineProblem | undefined {
  const described = describeCoded(error, branding);
  if (described === undefined) return undefined;
  const hint = hintOf(error, reader);
  return withCodeDocs(hint === undefined ? described : { ...described, hint }, branding);
}

/** What the reader can do about an error that knows its limit, or about a column no data set has. */
function hintOf(error: unknown, reader: HintReader): string | undefined {
  if (error instanceof ReportTooLargeError) {
    const ways = ["Print less, such as fewer rows with a table's `limit`", "split the report"];
    return limitHint({ ways, setting: `limits.budget.${error.setting}` }, error.limit, reader);
  }
  if (isDesignError(error)) return CODES[error.code].action;
  if (
    error instanceof TextLimitError ||
    error instanceof DiagramError ||
    error instanceof JobTimeoutError
  ) {
    const { advice } = CODES[error.code];
    return advice && limitHint(advice, error.limit, reader);
  }
  if (
    (error instanceof DataError || error instanceof ChartError || error instanceof BlockError) &&
    error.met !== undefined
  ) {
    return metHint(error.met, CODES[error.code].advice?.ways, reader);
  }
  if ((error instanceof DataError || error instanceof BlockError) && error.hint !== undefined) {
    return error.hint;
  }
  if (error instanceof BlockError && error.code === "block-column-missing") {
    const correct =
      "Correct the name, which `path` points at in the request, or give the data a column of that name.";
    if (!namesWithheld(error)) return correct;
    const setting = "render.namesInProblems";
    return reader === "operator"
      ? `${correct} Set ${variableOf(setting)}=true to let the message name the column.`
      : `${correct} The operator's setting ${setting} lets the message name the column.`;
  }
  return undefined;
}

/** The problem of an engine error, as describeError says, without the link to its code's entry. */
function describeCoded(error: unknown, branding: Branding): EngineProblem | undefined {
  // the data set in the request, or "" for data read without a request
  if (error instanceof DataError) return atPath(error.code, error.message, error.path);
  // before the other errors of a chart: a token stands in a design, which the request may have sent
  if (isDesignError(error)) {
    const { code, message, path } = error;
    return atPath(code, message, path.startsWith(SENT_DESIGN) ? path : "");
  }
  if (error instanceof LocaleError || error instanceof TemplateError) {
    const { code, message } = error;
    return { code, message };
  }
  if (
    error instanceof BlockError ||
    error instanceof ChartError ||
    error instanceof DiagramError ||
    error instanceof TextLimitError
  ) {
    const problem = atPath(error.code, error.message, inReport(error.path));
    if (!(error instanceof PivotViewError)) return problem;
    const issues = error.issues.map((issue) => ({
      code: issue.code,
      path: `/report${issue.path}`,
    }));
    return { ...problem, issues };
  }
  if (error instanceof ReportTooLargeError) {
    const { code, message, path, setting, limit, counted } = error;
    return { ...atPath(code, message, inReport(path)), budget: { setting, limit, counted } };
  }
  if (error instanceof PdfEngineError) {
    const page = error.docsPage ?? DOCS_PAGES[error.code];
    const docs = page === undefined ? undefined : docsLink(branding, page);
    const problem = { code: error.code, message: error.message } as const;
    return docs === undefined ? problem : { ...problem, docs };
  }
  if (error instanceof JobTimeoutError) {
    const { code, message, step } = error;
    return { code, message, step };
  }
  if (error instanceof FilledReportError) {
    const { code, message, errors } = error;
    return { code, message, errors };
  }
  if (error instanceof RenderWarningsError) {
    const { code, message, warnings } = error;
    return { code, message, warnings };
  }
  return undefined;
}
