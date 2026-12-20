// A pass over JSON text before JSON.parse builds it. JSON.parse makes every value an object in memory,
// up to about a hundred times the text, so the row, column and cell limits and the nesting are
// checked on the text first. The pass only counts: it skips strings and finds brackets, colons and
// commas. JSON.parse checks the syntax afterwards.
import { dataError } from "./errors.ts";
import { checkColumns, checkRows, type DataLimits } from "./limits.ts";

/** The messages for data that is no table, shared with the reader. */
export const SHAPE = "The JSON data must be an array of objects, one per row.";
export const NESTED =
  "A value is an object or an array; a value is text, a number, true, false or null.";

const QUOTE = 34;
const BACKSLASH = 92;

/**
 * The position of the quote that closes the string opening at `at`, or the end of the text. The
 * schemas' pass over a request's text skips strings with it too (schema/text-scan.ts).
 */
export function stringEnd(text: string, at: number): number {
  let close = text.indexOf('"', at + 1);
  while (close !== -1) {
    let backslashes = 0;
    while (text.charCodeAt(close - 1 - backslashes) === BACKSLASH) backslashes += 1;
    if (backslashes % 2 === 0) return close;
    close = text.indexOf('"', close + 1);
  }
  return text.length;
}

/** What the pass has counted: the depth, the row it is in and the keys. */
interface Count {
  /** Whether the text starts with an array; otherwise the reader refuses it after parsing. */
  array: boolean | undefined;
  depth: number;
  row: number;
  rowKeys: number;
  keys: number;
}

function step(char: string, count: Count, limits: DataLimits): void {
  if (char === "[" || char === "{") {
    count.depth += 1;
    count.array ??= char === "[";
    if (count.depth === 2) count.rowKeys = 0;
    if (count.depth > 2) throw dataError("data-shape", NESTED, { row: count.row });
    // a row is an object; an array as a row would be built whole before the reader refuses it
    if (count.depth === 2 && char === "[" && count.array) {
      throw dataError("data-shape", SHAPE, { row: count.row });
    }
  } else if (char === "]" || char === "}") {
    count.depth -= 1;
  } else if (char === "," && count.depth === 1) {
    count.row += 1;
    checkRows(count.row, 0, limits);
  } else if (char === ":" && count.depth === 2) {
    count.rowKeys += 1;
    count.keys += 1;
    checkColumns(count.rowKeys, limits);
    // every key is a cell: rows times columns is never less than the keys
    checkRows(1, count.keys, limits);
  }
}

/**
 * Refuses JSON text whose rows, keys or nesting are over what the reader accepts, before it is
 * parsed. A key a row names twice counts twice here; JSON.parse keeps one.
 */
export function precheckJson(text: string, limits: DataLimits): void {
  const count: Count = { array: undefined, depth: 0, row: 1, rowKeys: 0, keys: 0 };
  for (let at = 0; at < text.length; at += 1) {
    if (text.charCodeAt(at) === QUOTE) {
      at = stringEnd(text, at);
      continue;
    }
    step(text.charAt(at), count, limits);
  }
}
