// What the command line writes for a reader or a program, such as a problem or a report's warnings: one
// line of JSON, or lines of text, each without the characters a terminal or a log would act on.
import { UNPRINTABLE, type RenderWarning, type SettingsProblem } from "../engine/index.ts";
import type { Problem } from "./problems.ts";

/** `value` as one line of JSON. */
export function jsonLine(value: object): string {
  // JSON escapes C0 controls itself; C1 controls and formatting characters are escaped here too
  const escaped = JSON.stringify(value).replace(
    UNPRINTABLE,
    // every UTF-16 unit, so a character outside the BMP stays a valid pair
    (c) =>
      [...Array(c.length).keys()]
        .map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`)
        .join(""),
  );
  return `${escaped}\n`;
}

/** Lines as text, each without the characters a terminal would act on. */
export const textLines = (lines: readonly string[]) =>
  `${lines.map((line) => line.replace(UNPRINTABLE, "?")).join("\n")}\n`;

/** Rows of two columns, the first as wide as its longest text. */
export function columns(rows: readonly (readonly [string, string])[]): string[] {
  const width = Math.max(...rows.map(([first]) => first.length));
  return rows.map(([first, second]) => `  ${first.padEnd(width)}  ${second}`);
}

/** A problem as the caller asked for it: one JSON line, or text with the display name. */
export function problemText(problem: Problem, json: boolean, name: string): string {
  if (json) return jsonLine(problem);
  const lines = [`${name}: ${problem.message} (${problem.code})`];
  if (problem.path !== undefined) lines.push(`  at ${problem.path}`);
  for (const error of problem.errors ?? []) {
    const at = error.path === "" ? "the document" : error.path;
    lines.push(
      `  ${at}: ${error.message} (${error.code})${error.hint === "" ? "" : ` ${error.hint}`}`,
    );
  }
  for (const issue of problem.issues ?? []) lines.push(`  ${issue.path}: ${issue.code}`);
  for (const { source, message } of problem.settings ?? []) lines.push(`  ${source}: ${message}`);
  for (const { code, message, path } of problem.warnings ?? []) {
    lines.push(`  ${path ?? "the report"}: ${message} (${code})`);
  }
  if (problem.hint !== undefined) lines.push(...problem.hint.split("\n"));
  if (problem.docs !== undefined) lines.push(`See ${problem.docs}`);
  return textLines(lines);
}

/**
 * A report's warnings and what is wrong with the operator's `fonts`, as the caller asked for them: one
 * JSON line, or a line of text for each, a warning with its place and its hint below; "" for none.
 */
export function warningsText(
  warnings: readonly RenderWarning[],
  fonts: readonly SettingsProblem[],
  json: boolean,
  name: string,
): string {
  if (warnings.length + fonts.length === 0) return "";
  if (json) {
    return jsonLine({
      ...(warnings.length > 0 && { warnings }),
      ...(fonts.length > 0 && { settings: fonts }),
    });
  }
  return textLines([
    ...fonts.map(({ source, message }) => `${name}: warning: ${source}: ${message}`),
    ...warnings.flatMap(({ code, message, path, hint, docs }) => [
      `${name}: warning: ${message} (${code})`,
      ...(path === undefined ? [] : [`  at ${path}`]),
      `  ${hint}`,
      ...(docs === undefined ? [] : [`  See ${docs}`]),
    ]),
  ]);
}
