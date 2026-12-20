// The command `explain <code>`: prints a code's entry from the catalogue of codes
// (src/engine/codes/), the source docs/reference/problems.md is written from: its level, the exit
// code and the HTTP status it leads to, what happened, what to do, an example where one helps, and
// the links to the docs.
import {
  codeDocs,
  codeEntry,
  docsLink,
  nearestCodes,
  sitePage,
  type Branding,
} from "../engine/index.ts";
import { jsonLine, textLines } from "./output.ts";
import { CliError } from "./problems.ts";

/** The most characters of a name that is no code the error repeats. */
const MOST_SHOWN = 64;

/** The usage error for a name that is no code, with the nearest codes where there are some. */
function unknown(given: string, branding: Branding): CliError {
  const nearest = nearestCodes(given);
  const list = docsLink(branding, "reference/problems/");
  return new CliError({
    code: "code-unknown",
    // a code is short: a long name is no code and is not repeated whole
    message: `"${given.length > MOST_SHOWN ? `${given.slice(0, MOST_SHOWN)}...` : given}" is not a code.`,
    hint:
      nearest.length > 0
        ? `The nearest: ${nearest.join(", ")}.`
        : list === undefined
          ? `Give the code as an error or a warning names it.`
          : `The codes are listed at ${list}`,
  });
}

/** "Exit code 1 on the command line, HTTP status 422." for the answers a code leads to; undefined for a warning. */
function answerLine(exit: number | undefined, status: number | undefined): string | undefined {
  const parts = [
    ...(exit === undefined ? [] : [`exit code ${String(exit)} on the command line`]),
    ...(status === undefined ? [] : [`HTTP status ${String(status)}`]),
  ];
  const text = parts.join(", ");
  return text === "" ? undefined : `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** The entry of the code `given`, as one JSON line or as text; a CliError for no code. */
export function explainText(given: string, json: boolean, branding: Branding): string {
  const entry = codeEntry(given);
  if (entry === undefined) throw unknown(given, branding);
  const docs = codeDocs(branding, given);
  const more = entry.see === undefined ? undefined : docsLink(branding, sitePage(entry.see));
  const { level, exit, status, meaning, action, example } = entry;
  if (json) {
    return jsonLine({
      code: given,
      level,
      exit,
      status,
      meaning,
      action,
      example,
      docs,
      see: more,
    });
  }
  return textLines(
    [
      `${given} (${level})`,
      answerLine(exit, status),
      meaning,
      `What to do: ${action}`,
      example === undefined ? undefined : `Example: ${example}`,
      more === undefined ? undefined : `More: ${more}`,
    ].filter((line) => line !== undefined),
  );
}
