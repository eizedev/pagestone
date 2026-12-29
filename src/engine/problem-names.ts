// The names a problem is about: the columns and the data set. By default no message holds either,
// since both can be customer data and messages reach logs, job statuses and model answers
// (test/engine/error-privacy.test.ts). The operator's setting render.namesInProblems lets the
// messages name them (decision on #454), and a report on the server lets them name what its
// description holds (reports/stored.ts); renderPdf and checkRender then add them in one place,
// withNames. Names only, never a value of the data.
//
// Where an error is raised, the code that knows a column's name records it here with nameColumns.
// The names stay in a WeakMap beside the error, never on it: whatever prints an error object, such
// as a crash report, shows no name with the setting off. The data set comes from the request
// itself: the `data` of the block the error's path points into, or the data set at `/data/<n>`.
import { BlockError } from "./blocks/limits.ts";
import { ReportTooLargeError } from "./budget.ts";
import { ChartDesignError, ChartError } from "./charts/limits.ts";
import { DataError } from "./data/errors.ts";
import type { RenderRequest } from "./schema/types.ts";
import { TextLimitError } from "./text/limits.ts";
import { isPlainObject } from "./util/plain-object.ts";

/** What an error recorded beside it: the columns it is about, and a data set the request does not name. */
interface Names {
  readonly columns: readonly string[];
  readonly dataSet?: string;
}

const NAMES = new WeakMap<object, Names>();

/** The most characters of a name in a message: a column name in a CSV header can be of any length. */
const MAX_NAME = 80;

/** Records that `error` is about these columns; gives the error back, so a caller can throw it. */
export function nameColumns<T>(error: T, ...columns: readonly string[]): T {
  if (typeof error !== "object" || error === null) return error;
  const known = NAMES.get(error);
  const named = columns.filter((column) => column.trim() !== "");
  NAMES.set(error, { ...known, columns: [...(known?.columns ?? []), ...named] });
  return error;
}

/** Whether `error` is about columns its message does not name: render.namesInProblems is off. */
export const namesWithheld = (error: object): boolean =>
  (NAMES.get(error)?.columns.length ?? 0) > 0;

/** Records that `error` is about a data set the request names nowhere, such as an upload's. */
export function nameDataSet<T extends object>(error: T, dataSet: string): T {
  NAMES.set(error, { columns: NAMES.get(error)?.columns ?? [], dataSet });
  return error;
}

/**
 * The result of `work`, a reader's step over `columns`, the names it found: a DataError it raises
 * records the column its place numbers.
 */
export function inColumns<T>(columns: readonly string[], work: () => T): T {
  try {
    return work();
  } catch (error) {
    const at = error instanceof DataError ? error.place.column : undefined;
    const name = at === undefined ? undefined : columns[at - 1];
    throw name === undefined ? error : nameColumns(error, name);
  }
}

/** Gives `to`, an error raised again in place of `from`, the names `from` recorded. */
export function carryNames(from: unknown, to: object): void {
  const names = typeof from === "object" && from !== null ? NAMES.get(from) : undefined;
  if (names !== undefined) NAMES.set(to, names);
}

/** The steps of a JSON Pointer, unescaped (RFC 6901). */
const stepsOf = (pointer: string): string[] =>
  pointer
    .split("/")
    .slice(1)
    .map((step) => step.replaceAll("~1", "/").replaceAll("~0", "~"));

/** The `data` of the innermost block on the way along `pointer` from `root`, if one has it. */
function blockDataSet(root: unknown, pointer: string): string | undefined {
  let found: string | undefined;
  let node = root;
  for (const step of stepsOf(pointer)) {
    if (!(Array.isArray(node) || isPlainObject(node)) || !Object.hasOwn(node, step)) break;
    node = (node as Record<string, unknown>)[step];
    if (isPlainObject(node) && typeof node.type === "string" && typeof node.data === "string") {
      found = node.data;
    }
  }
  return found;
}

/** The data set an error's path points into, from the request: a data set's or a block's. */
function dataSetOf(error: unknown, request: RenderRequest): string | undefined {
  if (error instanceof DataError) {
    const index = /^\/data\/(\d+)(?:\/|$)/.exec(error.path)?.[1];
    return index === undefined ? undefined : request.data?.[Number(index)]?.name;
  }
  const inReport =
    error instanceof BlockError ||
    (error instanceof ChartError && !(error instanceof ChartDesignError)) ||
    error instanceof TextLimitError ||
    error instanceof ReportTooLargeError;
  return inReport ? blockDataSet(request.report, error.path) : undefined;
}

/**
 * The characters JSON.stringify leaves as they are that could change how a line reads: DEL, the
 * C1 controls (U+009B starts a terminal sequence), the formatting characters and the line and
 * paragraph separators. It escapes the C0 controls itself.
 */
const FORMATTING = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** The UTF-16 unit at `index` of `text` as a JSON escape, such as `\u202e` for a bidi override. */
const escaped = (text: string, index: number) =>
  `\\u${text.charCodeAt(index).toString(16).padStart(4, "0")}`;

/**
 * A name as a message quotes it: cut at MAX_NAME UTF-16 units, in JSON quotes. JSON.stringify
 * escapes the C0 control characters and a half of a pair the cut leaves; a formatting character,
 * such as a right-to-left override or a zero-width space, and a C1 control are escaped too, so a name cannot change how the
 * line around it reads.
 */
function quoted(name: string): string {
  const cut = name.length > MAX_NAME ? `${name.slice(0, MAX_NAME)}...` : name;
  return JSON.stringify(cut).replace(FORMATTING, (character) =>
    Array.from({ length: character.length }, (_, i) => escaped(character, i)).join(""),
  );
}

/** "Column "Umsatz", data set "sales"." for the names that are known, or "" for none. */
function namesText(columns: readonly string[], dataSet: string | undefined): string {
  const unique = [...new Set(columns)].map(quoted);
  const parts = [
    ...(unique.length === 0
      ? []
      : [`${unique.length > 1 ? "Columns" : "Column"} ${unique.join(", ")}`]),
    ...(dataSet === undefined ? [] : [`data set ${quoted(dataSet)}`]),
  ];
  if (parts.length === 0) return "";
  const text = parts.join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * What a message ends with when `named`, as the setting render.namesInProblems says: a space and
 * the names that are known, such as ` Column "Umsatz", data set "sales".`; else "". Every problem
 * that names names takes its end from here.
 */
export function namesSuffix(
  named: boolean | undefined,
  columns: readonly string[],
  dataSet: string | undefined,
): string {
  const text = named === true ? namesText(columns, dataSet) : "";
  return text === "" ? "" : ` ${text}`;
}

/**
 * What a message about a named value of a report (values/) ends with when `named`, as
 * render.namesInProblems says: ` Value "customer".`; else "".
 */
export const valueSuffix = (named: boolean | undefined, value: string): string =>
  named === true ? ` Value ${quoted(value)}.` : "";

/** The most of the texts in braces a message names. */
const MAX_BRACES = 5;

/**
 * What a warning about double braces that are no placeholder ends with when `named`, as
 * render.namesInProblems says: ` Found "{{first name}}".`, the first few, each once; else "".
 */
export function bracesSuffix(named: boolean | undefined, braces: readonly string[]): string {
  if (named !== true) return "";
  const each = [...new Set(braces)].slice(0, MAX_BRACES);
  return ` Found ${each.map(quoted).join(", ")}.`;
}

/**
 * Puts the names `error` is about at the end of its message: the columns its raiser recorded and
 * the data set its path points into in `request`. With `only`, the names of a report on the
 * server, just those among them; the others stay withheld. An error of another kind, or one
 * without names, stays as it is.
 */
export function withNames(
  error: unknown,
  request: RenderRequest,
  only?: ReadonlySet<string>,
): void {
  if (!(error instanceof Error)) return;
  const recorded = NAMES.get(error);
  const shown = (name: string) => only?.has(name) ?? true;
  const columns = recorded?.columns ?? [];
  const dataSet = recorded?.dataSet ?? dataSetOf(error, request);
  NAMES.set(error, { columns: columns.filter((name) => !shown(name)) });
  const named = dataSet !== undefined && shown(dataSet) ? dataSet : undefined;
  error.message += namesSuffix(true, columns.filter(shown), named);
}
