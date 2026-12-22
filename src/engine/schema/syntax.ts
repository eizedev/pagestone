// Why a text is no JSON, and what a message says about it. Nothing here quotes the text: a request
// holds its caller's data, and messages reach logs and answers.
import { stringEnd } from "../data/json-scan.ts";

/** Where a text stops being JSON, both counted from 1. */
interface TextPlace {
  readonly line: number;
  readonly column: number;
}

/** Why bytes are no JSON: their encoding, nothing in them, or their syntax, with its place if known. */
export type SyntaxFault =
  | { readonly kind: "encoding" }
  | { readonly kind: "empty" }
  | { readonly kind: "syntax"; readonly at?: TextPlace };

const [TAB, LF, CR, SPACE] = [9, 10, 13, 32];
const isSpace = (code: number) => code === SPACE || code === LF || code === CR || code === TAB;

/**
 * The place of the character at `index` of `text`, its lines counted as the parser counts them.
 * Nothing is held per line: a text at the size limit may be all line breaks.
 */
function placeAt(text: string, index: number): TextPlace {
  let line = 1;
  let start = 0;
  for (let at = 0; at < index; at += 1) {
    const code = text.charCodeAt(at);
    if (code === LF || (code === CR && text.charCodeAt(at + 1) !== LF)) {
      line += 1;
      start = at + 1;
    }
  }
  return { line, column: index - start + 1 };
}

/**
 * The first comma of `text` that a closing bracket follows, outside its strings; undefined when a
 * bracket closes after a colon before that, since the text stops being JSON there.
 */
function trailingComma(text: string): number | undefined {
  let last = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text.charAt(at);
    if (isSpace(text.charCodeAt(at))) continue;
    if (char === "]" || char === "}") {
      if (text.charAt(last) === ",") return last;
      if (text.charAt(last) === ":") return undefined;
    }
    last = at;
    if (char === '"') at = stringEnd(text, at);
  }
  return undefined;
}

/** Where `text` ends without the space after its last character. */
function endOf(text: string): number {
  let end = text.length;
  while (end > 0 && isSpace(text.charCodeAt(end - 1))) end -= 1;
  return end;
}

/**
 * Why JSON.parse refused `text` with `error`. Of the parser's message only the place at its end is
 * used, since the rest may quote the text. It names no place for a character it did not expect, nor
 * for a text that ends too early: a comma before `]` and the end of the text are found here.
 */
export function syntaxFault(text: string, error: unknown): SyntaxFault {
  const end = endOf(text);
  if (end === 0) return { kind: "empty" };
  const message = error instanceof Error ? error.message : "";
  const [, line, column] = / at position \d+ \(line (\d+) column (\d+)\)$/.exec(message) ?? [];
  if (line !== undefined) {
    return { kind: "syntax", at: { line: Number(line), column: Number(column) } };
  }
  let index: number | undefined;
  if (message === "Unexpected end of JSON input") index = end;
  else if (/^Unexpected token '[\]}]'/.test(message)) index = trailingComma(text);
  return index === undefined ? { kind: "syntax" } : { kind: "syntax", at: placeAt(text, index) };
}

/** The message and hint of request-syntax: `subject`, such as the file's name, is not JSON. */
export function notJson(subject: string, fault: SyntaxFault): { message: string; hint: string } {
  if (fault.kind === "empty") {
    return {
      message: `${subject} is empty: no request came.`,
      hint: "Send a render request as JSON.",
    };
  }
  if (fault.kind === "encoding" || fault.at === undefined) {
    const encoding = fault.kind === "encoding" ? " in UTF-8" : "";
    return {
      message: `${subject} is not JSON${encoding}.`,
      hint: "Check it with a JSON tool, such as jq.",
    };
  }
  const { line, column } = fault.at;
  return {
    message: `${subject} is not JSON: the error is at line ${String(line)}, column ${String(column)}.`,
    hint: "Check that place and what stands just before it, such as a comma, a quote or a bracket.",
  };
}
