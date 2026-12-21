// One entry of the catalogue of codes (index.ts): the level of a code, what it means and what to
// do about it. The entries are the one place each code is explained: the reference page
// docs/reference/problems.md is written from them (scripts/codes.ts), `pagestone explain` prints
// them, and a warning's hint is its entry's action.
import { limitHint, type LimitAdvice } from "../settings/raise.ts";

/**
 * How bad a code is; a render without any is `ok`. `warning`: the PDF prints, but something looks
 * poor or differs from the request. `critical`: no PDF, because of the request or its data, or a
 * limit stops it: exit code 1 or 2 or 3, or a 4xx answer. `fault`: no PDF, because Pagestone itself failed
 * or the host does not let it work: exit code 4 or 5, or a 5xx answer. Each entry names its own.
 */
export type CodeLevel = "warning" | "critical" | "fault";

/** The parts of the reference page, in its order: who raises a code. */
export const CODE_AREAS = Object.freeze({
  warnings: "Warnings",
  request: "The request",
  data: "Data",
  blocks: "Blocks, charts, text and diagrams",
  templates: "Templates",
  printing: "Printing",
  server: "The REST server and MCP",
  cli: "The command line",
} as const);

export type CodeArea = keyof typeof CODE_AREAS;

/** What a code means, as a reader and a program take it. */
export interface CodeEntry {
  readonly level: CodeLevel;
  readonly area: CodeArea;
  /** What happened, in one or two sentences. */
  readonly meaning: string;
  /** What to do about it. */
  readonly action: string;
  /** For a code of one limit: how to stay within it, and its setting. The action is made from it. */
  readonly advice?: LimitAdvice;
  /** A short example of a request or a call that meets it, where one helps. */
  readonly example?: string;
  /** The docs page that explains more, relative to docs/, such as `concepts/printing.md#the-sandbox`. */
  readonly see?: string;
  /** The command line's exit code for it; none where the command line never ends with it. */
  readonly exit?: number;
  /** The HTTP status of the REST server's answer with it; none where no answer carries it. */
  readonly status?: number;
}

/** How a program answers with a code: the command line's exit code and the HTTP status. */
export type CodeAnswer = Pick<CodeEntry, "exit" | "status">;

/** The fields of an entry its area does not give. */
type Given = Omit<CodeEntry, "area">;

/** An entry of `level`, with an example, a page to see or its own answer where one is needed. */
export const entry = (
  level: CodeLevel,
  meaning: string,
  action: string,
  more: Pick<CodeEntry, "example" | "see" | "exit" | "status"> = {},
): Given => ({ level, meaning, action, ...more });

/**
 * The `critical` entry of a code that stands for one limit: its action, and the hint of an error
 * that knows the limit's value (errors.ts), come from `ways` and `setting`. `note` ends the action
 * where a second setting stands behind the code; the error then says which one it met.
 */
export const overLimit = (
  meaning: string,
  ways: readonly string[],
  setting: LimitAdvice["setting"],
  {
    note,
    ...more
  }: Pick<CodeEntry, "example" | "see" | "exit" | "status"> & { readonly note?: string } = {},
): Given => {
  const advice = { ways, setting };
  const action = limitHint(advice) + (note === undefined ? "" : ` ${note}`);
  return { ...entry("critical", meaning, action, more), advice };
};

/**
 * The answer of the engine's codes, by whose problem it is: a request that cannot be rendered as
 * sent exits with 1 and answers 422, a print engine that failed on its own exits with 4 and
 * answers 503. A code's level thus sets its answer, so a changed level is a breaking change too
 * (docs/versioning.md); test/engine/codes.test.ts pins both.
 */
export const ENGINE_ANSWERS: Readonly<Partial<Record<CodeLevel, CodeAnswer>>> = {
  critical: { exit: 1, status: 422 },
  fault: { exit: 4, status: 503 },
};

/** Whether an entry names its own answer. */
const owns = (given: Given) => given.exit !== undefined || given.status !== undefined;

/**
 * The entries of one area, each with its area and `see` unless it names a page of its own, and
 * the answer `answers` gives its level unless it names an exit code or a status of its own.
 */
export function inArea<T extends Record<string, Given>>(
  area: CodeArea,
  see: string,
  entries: T,
  answers: Readonly<Partial<Record<CodeLevel, CodeAnswer>>> = {},
): { readonly [K in keyof T]: CodeEntry } {
  return Object.fromEntries(
    Object.entries(entries).map(([code, given]) => [
      code,
      Object.freeze({ see, ...(owns(given) ? {} : answers[given.level]), ...given, area }),
    ]),
  ) as { readonly [K in keyof T]: CodeEntry };
}
