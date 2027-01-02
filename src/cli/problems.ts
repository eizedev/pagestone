// What the command line tells its caller when it cannot do what it was asked: an exit code, and a
// problem with a code, a message and, where known, a hint, a place in the request and the schema
// errors. The codes of the engine pass through as the engine names them, so a script can match on
// the same codes the REST API's Problem Details carry (src/server/problem.ts). Its own codes are
// about what only it does: arguments and files.
import {
  BRANDING_VARIABLES,
  BrandingError,
  codeEntry,
  DEFAULT_BRANDING,
  describeError,
  DesignFileError,
  withCodeDocs,
  type Code,
  type Branding,
  type BudgetProblem,
  type HintReader,
  type JobStep,
  type RenderWarning,
  type SchemaError,
  type SettingsProblem,
  type ViewIssue,
} from "../engine/index.ts";

/** The exit codes. docs/reference/cli.md lists them, and a test checks the page against this. */
export const EXIT_CODES = Object.freeze({
  /** Done: the PDF is written, or the request is valid. */
  ok: 0,
  /** The request or its data cannot be rendered as sent: it is not valid, or the engine refused it. */
  input: 1,
  /** The command line was used wrongly: an unknown command or option, or a missing value. */
  usage: 2,
  /** A file cannot be read or written, or is refused: outside the root, too large, not a file. */
  file: 3,
  /** The print browser cannot be installed or does not start, or the PDF engine failed on its own. */
  engine: 4,
  /** An error the command line did not expect: a bug, to be reported. */
  internal: 5,
});

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

/** What a caller is told about a failure, as text or as one JSON object (--json). */
export interface Problem {
  readonly code: Code;
  readonly message: string;
  readonly hint?: string;
  /** Where in the request, as a JSON Pointer (RFC 6901). */
  readonly path?: string;
  /** Every error validation found, for `request-invalid`. */
  readonly errors?: readonly SchemaError[];
  /** For `report-too-large`: the setting of the print budget, its limit and what was counted. */
  readonly budget?: BudgetProblem;
  /** The docs page that says what to do, under the operator's docs base, if links are on. */
  readonly docs?: string;
  /** For `block-view`: every issue of the pivot's view, as pivotkit's code and its place. */
  readonly issues?: readonly ViewIssue[];
  /** For `job-timeout`: the step that was running when the time ran out. */
  readonly step?: JobStep;
  /** For `settings-invalid`: every wrong setting, with where it was set. For `report-broken` and `template-broken`: every problem, with its file and place. */
  readonly settings?: readonly SettingsProblem[];
  /** For `render-warnings`: the warnings the render stopped on. */
  readonly warnings?: readonly RenderWarning[];
}

const EXITS: ReadonlySet<number> = new Set(Object.values(EXIT_CODES));

/**
 * The exit code of `code`, as its entry in the catalogue of codes names it: the one place a code's
 * exit code is set (docs/versioning.md keeps it). A code without one is a bug here: internal.
 */
function exitOf(code: Code): ExitCode {
  const exit = codeEntry(code)?.exit;
  return exit !== undefined && EXITS.has(exit) ? (exit as ExitCode) : EXIT_CODES.internal;
}

/** A failure of the command line itself, with its code's exit code. */
export class CliError extends Error {
  readonly exit: ExitCode;
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.message);
    this.name = "CliError";
    this.exit = exitOf(problem.code);
    this.problem = problem;
  }
}

/** A usage error, with the hint to read the help. */
export function usageError(message: string, hint: string): CliError {
  return new CliError({ code: "usage-error", message, hint });
}

/** A file that cannot be read, written or is refused. */
export function fileError(code: Code, message: string, hint?: string): CliError {
  return new CliError(hint === undefined ? { code, message } : { code, message, hint });
}

/**
 * The exit code and the problem of any error, with `branding`'s docs links and support line. A
 * logo that branding.logo names and that cannot be used is wrong usage, one that cannot be read a
 * file problem. An error that is neither the command line's nor the engine's is internal: its message
 * may hold anything, so only its kind is shown, never its stack. Its hints are for the `operator`,
 * who runs the command line, unless `reader` says otherwise.
 */
export function problemOf(
  error: unknown,
  branding: Branding = DEFAULT_BRANDING,
  reader: HintReader = "operator",
): { exit: ExitCode; problem: Problem } {
  const { exit, problem } = problemOfAny(error, branding, reader);
  return { exit, problem: withCodeDocs(problem, branding) };
}

/** The exit code and the problem of any error, as problemOf says, without the link to its entry. */
function problemOfAny(
  error: unknown,
  branding: Branding,
  reader: HintReader,
): { exit: ExitCode; problem: Problem } {
  if (error instanceof CliError) return { exit: error.exit, problem: error.problem };
  if (error instanceof BrandingError) {
    const variable = BRANDING_VARIABLES[error.setting];
    const hint = `Correct branding.${error.setting} (${variable}), or leave it unset for the default.`;
    return {
      exit: exitOf(error.code),
      problem: { code: error.code, message: error.message, hint },
    };
  }
  const problem = describeError(error, branding, reader);
  if (problem !== undefined && error instanceof DesignFileError) {
    // the operator reads every problem of the file at once, to correct them in one go
    const settings = error.problems.map(({ path, message }) => ({
      source: `design.file, ${error.file}${path === "" ? "" : ` at ${path}`}`,
      message,
    }));
    return { exit: exitOf(problem.code), problem: { ...problem, settings } };
  }
  if (problem !== undefined) return { exit: exitOf(problem.code), problem };
  const kind = error instanceof Error ? error.name : typeof error;
  return {
    exit: EXIT_CODES.internal,
    problem: {
      code: "internal-error",
      message: `An unexpected error (${kind}) stopped the command.`,
      hint: [
        "This is a bug. Report it with the command you ran and the version (--version).",
        branding.support,
      ]
        .filter((part) => part !== null)
        .join(" "),
    },
  };
}
