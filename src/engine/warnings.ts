// The warnings of a render: what prints, but looks poor or differs from the request, such as axis
// labels a chart had to skip. A warning does not stop a render; the PDF prints and the caller gets
// the list beside it. The operator's `render.failOn` sets from which level a render fails instead,
// and a request or a command may only make that stricter (decision on #330). Each code is public
// interface, listed with its meaning on docs/reference/warnings.md.

/** The levels a render may fail from: `critical` fails only on errors, `warning` on any warning. */
export const FAIL_ON = Object.freeze(["critical", "warning"] as const);
export type FailOn = (typeof FAIL_ON)[number];

/** The hint of each warning's code: what a report author can do about it. */
const HINTS = {
  "chart-labels-ambiguous":
    "Shorten the names so they differ early on, or give the chart more room.",
  "chart-labels-skipped":
    "Show fewer categories, such as weeks instead of days, or a table for this many.",
  "pie-all-zero": "Check the data set; a pie shows shares of a whole above 0.",
  "pie-percent-sum":
    "Give percentages that add up to 100, or plain values with share, which prints each slice's share.",
  "pie-slice-unlabelled":
    "Leave the categories of 0 out of the data set, or show them in a bar chart or a table.",
} as const;

/** The code of a warning, as docs/reference/warnings.md lists it. */
export type WarningCode = keyof typeof HINTS;

/** One warning, in the shape of an error's item: its code, what happened, where, and what to do. */
export interface RenderWarning {
  readonly code: WarningCode;
  /** What prints differently from the request; it holds no value from the data. */
  readonly message: string;
  /** Where in the request, as a JSON Pointer (RFC 6901), when the warning knows it. */
  readonly path?: string;
  readonly hint: string;
}

/** What takes a warning while a render runs. */
export type Warn = (warning: RenderWarning) => void;

/** The warning of `code`, with its hint, at `path` when it is known. */
export function warning(code: WarningCode, message: string, path?: string): RenderWarning {
  const hint = HINTS[code];
  return path === undefined ? { code, message, hint } : { code, message, path, hint };
}

/** `warn`, with each warning's path as `move` makes it from the path it came with. */
export function warnMoved(warn: Warn | undefined, move: (path: string) => string): Warn | undefined {
  return warn && ((given) => {
    warn({ ...given, path: move(given.path ?? "") });
  });
}

/** `warn`, with `place` in front of each warning's path: a block's place, for a warning in it. */
export const warnAt = (warn: Warn | undefined, place: string): Warn | undefined =>
  warnMoved(warn, (path) => place + path);

/**
 * The level a render fails from: the operator's, unless a request or a command asks for a
 * stricter one. Neither may loosen the operator's, so an operator can rely on every run failing
 * on warnings.
 */
export function failOnOf(operator: FailOn, ...asked: readonly (FailOn | undefined)[]): FailOn {
  return [operator, ...asked].includes("warning") ? "warning" : "critical";
}

/** A render that stopped on its warnings, as its level asked: no PDF, the warnings instead. */
export class RenderWarningsError extends Error {
  readonly code = "render-warnings";
  readonly warnings: readonly RenderWarning[];

  constructor(warnings: readonly RenderWarning[]) {
    const count = warnings.length;
    super(
      `The report has ${String(count)} warning${count === 1 ? "" : "s"}, and the render fails on warnings.`,
    );
    this.name = "RenderWarningsError";
    this.warnings = warnings;
  }
}

/** Throws a RenderWarningsError when there are warnings and the render fails on them. */
export function stopOnWarnings(failOn: FailOn, warnings: readonly RenderWarning[]): void {
  if (failOn === "warning" && warnings.length > 0) throw new RenderWarningsError(warnings);
}
