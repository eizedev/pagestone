// What the server says of a report's warnings beside the answer itself
// (docs/reference/problems.md): the headers of a PDF from /v1/render, and the codes on a log line.
// The full list, with messages and hints, is in /v1/validate, the job and its webhook.
import type { RenderWarning } from "../engine/index.ts";

/** The most warnings Report-Warnings names, so a report of many charts keeps its header short. */
export const HEADER_ENTRIES = 20;

/** Printable ASCII, what an RFC 9651 String may hold. */
const PRINTABLE = /^[\x20-\x7e]*$/;

/** `text` as an RFC 9651 String: in quotes, with `"` and `\` escaped. */
const sfString = (text: string) => `"${text.replaceAll(/["\\]/g, "\\$&")}"`;

/**
 * The headers of a PDF with `warnings`: Report-Warnings, an RFC 9651 List of the first
 * HEADER_ENTRIES codes, each with its path as a parameter, and Report-Warnings-Count with how many
 * there are in all. None without warnings.
 */
export function warningHeaders(warnings: readonly RenderWarning[]): Record<string, string> {
  if (warnings.length === 0) return {};
  const entries = warnings.slice(0, HEADER_ENTRIES).map(({ code, path }) =>
    // a code is an RFC 9651 Token; a path is the report's own field names and indexes
    path === undefined || !PRINTABLE.test(path) ? code : `${code};path=${sfString(path)}`,
  );
  return {
    "report-warnings": entries.join(", "),
    "report-warnings-count": String(warnings.length),
  };
}

/** The codes of `warnings` for a log line, each once, comma-separated; undefined for none. */
export function warningCodes(warnings: readonly RenderWarning[] | undefined): string | undefined {
  if (warnings === undefined || warnings.length === 0) return undefined;
  return [...new Set(warnings.map((each) => each.code))].join(",");
}
