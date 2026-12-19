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
import { RenderWarningsError, type RenderWarning } from "./warnings.ts";
import { CODES, sitePage, withCodeDocs, type Code } from "./codes/index.ts";

/** An engine error as a caller sees it. */
export interface EngineProblem {
  /** The error's code, as the engine's error classes and the docs pages name it. */
  readonly code: Code;
  readonly message: string;
  /** Where in the request, as a JSON Pointer (RFC 6901), when the error knows it. */
  readonly path?: string;
  /**
   * Whose problem it is: `input` when the request or its data cannot be rendered as sent, `engine`
   * when the PDF engine failed on its own, such as a browser that did not start.
   */
  readonly cause: "input" | "engine";
  /** For `report-too-large`: the limit of the print budget the report is over (budget.ts). */
  readonly budget?: BudgetProblem;
  /**
   * The docs page that says what to do, when docs links are on: the page of the fix for the
   * print engine's launch, sandbox and unsafe, else the code's entry on the reference page.
   */
  readonly docs?: string;
  /**
   * For `block-view`: every issue pivotkit found in the view, as its code and its place in the
   * request. pivotkit's messages are left out: they name columns of the data, which only the
   * message names with render.namesInProblems (problem-names.ts).
   */
  readonly issues?: readonly ViewIssue[];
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

/** The PDF engine's codes that are about the engine, not about the document it was given. */
const ENGINE_CAUSES: ReadonlySet<PdfEngineErrorCode> = new Set([
  "browser-missing",
  "launch",
  "sandbox",
  "unsafe",
  "crash",
  "closed",
]);

/**
 * The docs page of each code whose fix is the operator's: the host must allow the browser. That of
 * `launch` is the one its code's entry names, the system libraries the browser needs.
 */
const DOCS_PAGES: Readonly<Partial<Record<PdfEngineErrorCode, string | undefined>>> = {
  launch: CODES.launch.see === undefined ? undefined : sitePage(CODES.launch.see),
  sandbox: "concepts/printing/#the-sandbox",
  unsafe: "concepts/printing/#the-sandbox",
};

const CODED = [LocaleError, TemplateError] as const;

/** An input problem at `path` in the request, or without a path where it is "". */
function atPath(code: Code, message: string, path: string) {
  return path === ""
    ? ({ code, message, cause: "input" } as const)
    : ({ code, message, path, cause: "input" } as const);
}

/** The path in the request of a place in the report, or "" for none. */
const inReport = (path: string) => (path === "" ? "" : `/report${path}`);

/**
 * The problem an engine error describes, with a path into the request where the error knows one:
 * the data set, a design token, or the place of a block in the report, prefixed with `/report`.
 * Undefined for any other error. Every problem links a docs page under `branding`'s docs base: the
 * page of the fix for a problem of the PDF engine that has one, else its code's entry (codes/).
 */
export function describeError(
  error: unknown,
  branding: Branding = DEFAULT_BRANDING,
): EngineProblem | undefined {
  const described = describeCoded(error, branding);
  return described && withCodeDocs(described, branding);
}

/** The problem of an engine error, as describeError says, without the link to its code's entry. */
function describeCoded(error: unknown, branding: Branding): EngineProblem | undefined {
  // the data set in the request, or "" for data read without a request; a design error's token
  if (
    error instanceof DataError ||
    error instanceof ChartDesignError ||
    error instanceof DiagramDesignError
  ) {
    return atPath(error.code, error.message, error.path);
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
    const cause = ENGINE_CAUSES.has(error.code) ? "engine" : "input";
    const page = DOCS_PAGES[error.code];
    const docs = page === undefined ? undefined : docsLink(branding, page);
    const problem = { code: error.code, message: error.message, cause } as const;
    return docs === undefined ? problem : { ...problem, docs };
  }
  if (error instanceof JobTimeoutError) {
    const { code, message, step } = error;
    return { code, message, cause: "input", step };
  }
  if (error instanceof RenderWarningsError) {
    const { code, message, warnings } = error;
    return { code, message, cause: "input", warnings };
  }
  if (CODED.some((type) => error instanceof type)) {
    const { code, message } = error as InstanceType<(typeof CODED)[number]>;
    return { code, message, cause: "input" };
  }
  return undefined;
}
