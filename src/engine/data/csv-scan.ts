// Splits CSV text into rows of fields, as RFC 4180 describes: fields separated by the delimiter, a
// field in double quotes may hold the delimiter, line breaks and quotes (a quote is doubled inside).
// Stricter than many readers, so a broken file fails with its line instead of shifting values into
// the wrong columns: a quote inside a field without quotes, text after a closing quote and a quote
// that is never closed are errors. Lines end in CRLF, LF or CR.
import { countLineBreaks } from "./lines.ts";
import { dataError } from "./errors.ts";
import { checkColumns, type DataLimits } from "./limits.ts";

const QUOTE = '"';

export interface CsvRow {
  readonly fields: string[];
  /** The line the row starts on, counted from 1. */
  readonly line: number;
}

/** Where the scanner is: the position in the text and the line it is on. */
interface Cursor {
  at: number;
  line: number;
}

function isBreak(char: string | undefined): boolean {
  return char === "\n" || char === "\r";
}

/** Moves past a line break at the cursor (CRLF counts once) and counts the line. */
function skipBreak(text: string, cursor: Cursor): void {
  cursor.at += text.startsWith("\r\n", cursor.at) ? 2 : 1;
  cursor.line += 1;
}

/** A quoted field from the cursor, which is on its opening quote; the cursor ends after the closing quote. */
function quotedField(text: string, cursor: Cursor, delimiter: string): string {
  const openLine = cursor.line;
  let value = "";
  let from = cursor.at + 1;
  for (;;) {
    const close = text.indexOf(QUOTE, from);
    if (close === -1) {
      throw dataError("data-syntax", "A quote that opens a value is never closed.", {
        line: openLine,
      });
    }
    cursor.line += countLineBreaks(text, from, close);
    value += text.slice(from, close);
    if (text[close + 1] === QUOTE) {
      value += QUOTE;
      from = close + 2;
      continue;
    }
    cursor.at = close + 1;
    const next = text[cursor.at];
    if (next !== undefined && next !== delimiter && !isBreak(next)) {
      throw dataError("data-syntax", "Text follows the closing quote of a value.", {
        line: cursor.line,
      });
    }
    return value;
  }
}

/** A field without quotes from the cursor, up to the delimiter, a line break or the end. */
function plainField(text: string, cursor: Cursor, delimiter: string): string {
  let end = cursor.at;
  while (end < text.length && text[end] !== delimiter && !isBreak(text[end])) end += 1;
  const value = text.slice(cursor.at, end);
  if (value.includes(QUOTE)) {
    throw dataError(
      "data-syntax",
      "A value without quotes holds a quote; enclose it in quotes and double the quote.",
      {
        line: cursor.line,
      },
    );
  }
  cursor.at = end;
  return value;
}

/** One row from the cursor; stops as soon as it has more fields than the column limit. */
function row(text: string, cursor: Cursor, delimiter: string, limits: DataLimits): CsvRow {
  const line = cursor.line;
  const fields: string[] = [];
  for (;;) {
    const field =
      text[cursor.at] === QUOTE
        ? quotedField(text, cursor, delimiter)
        : plainField(text, cursor, delimiter);
    fields.push(field);
    checkColumns(fields.length, limits, line);
    if (text[cursor.at] !== delimiter) break;
    cursor.at += 1;
  }
  if (cursor.at < text.length) skipBreak(text, cursor);
  return { fields, line };
}

/** The end of the text without the line breaks at its end. */
function contentEnd(text: string): number {
  let end = text.length;
  while (end > 0 && isBreak(text[end - 1])) end -= 1;
  return end;
}

/**
 * The rows of CSV text, one at a time, so the caller can check its limits before the next row is
 * read. Line breaks at the end of the text add no row. An empty line before them is a row with one
 * empty value, as RFC 4180 reads it: nothing is dropped unseen.
 */
export function* csvRows(text: string, delimiter: string, limits: DataLimits): Generator<CsvRow> {
  const cursor: Cursor = { at: 0, line: 1 };
  // found once: looking ahead from every row would take time in the square of the empty lines
  const end = contentEnd(text);
  while (cursor.at < end) {
    yield row(text, cursor, delimiter, limits);
  }
}
