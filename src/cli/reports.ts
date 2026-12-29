// The command `reports`: the reports of reports.dir a request may name, with what each takes, as
// GET /v1/reports lists them.
import { brokenProblems, listReports, type ListedReport, type Settings } from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { COMMAND } from "./name.ts";
import { jsonLine, textLines } from "./output.ts";
import { CliError } from "./problems.ts";

/** A value on its line: its type or the words it may be, and what it is. */
function valueLine({ name, type, oneOf, description }: ListedReport["values"][number]): string {
  const takes = oneOf === undefined ? type : `one of ${oneOf.join(", ")}`;
  return `  --value ${name}=<${takes}>${description === undefined ? "" : `  ${description}`}`;
}

/** A data set on its line, with its checked columns below. */
function dataLines({ name, format, minRows, columns }: ListedReport["data"][number]): string[] {
  const rows =
    minRows === undefined ? "" : `, at least ${String(minRows)} row${minRows === 1 ? "" : "s"}`;
  return [
    `  --data ${name}=<file>  ${format}${rows}`,
    ...columns.map(
      ({ column, type, required }) =>
        `      ${[`${column}: ${type ?? "as it is"}`, ...(required === true ? ["required"] : [])].join(", ")}`,
    ),
  ];
}

/** The reports for a reader, each with the options that fill it, or as one JSON line. */
function reportsText({ reports }: Settings, json: boolean): string {
  const list = listReports(reports.stored);
  if (json) return jsonLine(list);
  if (list.reports.length === 0) {
    const none =
      reports.dir === ""
        ? "There are no reports: the setting reports.dir names their folder."
        : "The folder of reports.dir holds no report that can be used.";
    return textLines([none]);
  }
  return textLines([
    ...list.reports.flatMap(({ name, description, values, data }) => [
      `${name}: ${description}`,
      ...values.map(valueLine),
      ...data.flatMap(dataLines),
    ]),
    `Print one: ${COMMAND} render --report <name> --output report.pdf, with a --value for each value and a --data for each data set.`,
  ]);
}

/** Writes the list to `stdout`, then fails with every problem of the broken reports, if any. */
export function showReports(settings: Settings, json: boolean, stdout: Io["stdout"]): void {
  stdout.write(reportsText(settings, json));
  const { broken } = settings.reports;
  if (broken.length === 0) return;
  const count = broken.length === 1 ? "1 report is" : `${String(broken.length)} reports are`;
  throw new CliError({
    code: "report-broken",
    message: `${count} broken and cannot be used.`,
    settings: brokenProblems(broken),
  });
}
