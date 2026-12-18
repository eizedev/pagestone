// One entry of the catalogue of codes (index.ts): the level of a code, what it means and what to
// do about it. The entries are the one place each code is explained: the reference page
// docs/reference/problems.md is written from them (scripts/codes.ts), `pagestone explain` prints
// them, and a warning's hint is its entry's action.

/**
 * How bad a code is. `warning`: the PDF prints, but something looks poor or differs from the
 * request. `critical`: the request or its data cannot be printed as sent, or a protective limit
 * stops it; no PDF. `fault`: Pagestone itself failed, or the host does not let it work; no PDF.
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
  /** A short example of a request or a call that meets it, where one helps. */
  readonly example?: string;
  /** The docs page that explains more, relative to docs/, such as `concepts/printing.md#the-sandbox`. */
  readonly see?: string;
}

/** The fields of an entry its area does not give. */
type Given = Omit<CodeEntry, "area">;

/** An entry of `level`, with an example or a page to see where one helps. */
export const entry = (
  level: CodeLevel,
  meaning: string,
  action: string,
  more: Pick<CodeEntry, "example" | "see"> = {},
): Given => ({ level, meaning, action, ...more });

/** The entries of one area, each with its area and `see` unless it names a page of its own. */
export function inArea<T extends Record<string, Given>>(
  area: CodeArea,
  see: string,
  entries: T,
): { readonly [K in keyof T]: CodeEntry } {
  return Object.fromEntries(
    Object.entries(entries).map(([code, given]) => [code, Object.freeze({ see, ...given, area })]),
  ) as { readonly [K in keyof T]: CodeEntry };
}
