// The command `explain <code>`: prints a code's entry from the catalogue of codes
// (src/engine/codes/), the source docs/reference/problems.md is written from: its level, what
// happened, what to do, an example where one helps, and the links to the docs.
import {
  codeDocs,
  codeEntry,
  docsLink,
  nearestCodes,
  sitePage,
  type Branding,
} from "../engine/index.ts";
import { jsonLine, textLines } from "./output.ts";
import { CliError, EXIT_CODES } from "./problems.ts";

/** The most characters of a name that is no code the error repeats. */
const MOST_SHOWN = 64;

/** The usage error for a name that is no code, with the nearest codes where there are some. */
function unknown(given: string, branding: Branding): CliError {
  const nearest = nearestCodes(given);
  const list = docsLink(branding, "reference/problems/");
  return new CliError(EXIT_CODES.usage, {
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

/** The entry of the code `given`, as one JSON line or as text; a CliError for no code. */
export function explainText(given: string, json: boolean, branding: Branding): string {
  const entry = codeEntry(given);
  if (entry === undefined) throw unknown(given, branding);
  const docs = codeDocs(branding, given);
  const more = entry.see === undefined ? undefined : docsLink(branding, sitePage(entry.see));
  const { level, meaning, action, example } = entry;
  if (json) {
    return jsonLine({ code: given, level, meaning, action, example, docs, see: more });
  }
  return textLines(
    [
      `${given} (${level})`,
      meaning,
      `What to do: ${action}`,
      example === undefined ? undefined : `Example: ${example}`,
      more === undefined ? undefined : `More: ${more}`,
    ].filter((line) => line !== undefined),
  );
}
