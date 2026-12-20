// The warnings of a render: what prints, but looks poor or differs from the request, such as axis
// labels a chart had to skip. A warning does not stop a render; the PDF prints and the caller gets
// the list beside it. The operator's `render.failOn` sets from which level a render fails instead,
// and a request or a command may only make that stricter (decision on #330). Each code is public
// interface, with its entry in the catalogue of codes (codes/), whose action is its hint.
import { CODES, type WarningCode } from "./codes/index.ts";

export type { WarningCode } from "./codes/index.ts";

/** The levels a render may fail from: `critical` fails only on errors, `warning` on any warning. */
export const FAIL_ON = Object.freeze(["critical", "warning"] as const);
export type FailOn = (typeof FAIL_ON)[number];

/** One warning, in the shape of an error's item: its code, what happened, where, and what to do. */
export interface RenderWarning {
  readonly code: WarningCode;
  /** What prints differently from the request; it holds no value from the data. */
  readonly message: string;
  /** Where in the request, as a JSON Pointer (RFC 6901), when the warning knows it. */
  readonly path?: string;
  /** The link to the code's entry on the reference page, when docs links are on. */
  readonly docs?: string;
  readonly hint: string;
}

/**
 * A list of warnings as a JSON Schema, for every answer that carries one: the REST answers in the
 * OpenAPI document and the MCP tools' output schemas.
 */
export const WARNINGS_SCHEMA: Readonly<Record<string, unknown>> = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["code", "message", "hint"],
    properties: {
      code: {
        type: "string",
        description: "What a caller matches on; listed on the problems page.",
      },
      message: { type: "string" },
      path: { type: "string", description: "Where in the request, as a JSON Pointer." },
      hint: { type: "string" },
      docs: { type: "string", description: "The link to the code's entry on the problems page." },
    },
  },
};

/** What takes a warning while a render runs. */
export type Warn = (warning: RenderWarning) => void;

/** The warning of `code`, with its hint, at `path` when it is known. */
export function warning(code: WarningCode, message: string, path?: string): RenderWarning {
  const hint = CODES[code].action;
  return path === undefined ? { code, message, hint } : { code, message, path, hint };
}

/** `warn`, with each warning's path as `move` makes it from the path it came with. */
export function warnMoved(
  warn: Warn | undefined,
  move: (path: string) => string,
): Warn | undefined {
  return (
    warn &&
    ((given) => {
      warn({ ...given, path: move(given.path ?? "") });
    })
  );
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
