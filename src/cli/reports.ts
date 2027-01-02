// The command `reports`: the reports of reports.dir a request may name, with what each takes, as
// GET /v1/reports lists them.
import { folderProblems, listReports, type ListedReport, type Settings } from "../engine/index.ts";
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

/** How many of `what` are broken, as a sentence starts or goes on; "" for none. */
const countOf = (count: number, what: string) =>
  count === 0 ? "" : `${String(count)} ${what}${count === 1 ? "" : "s"}`;

/**
 * Writes the list to `stdout`, then fails with every problem of the broken reports, and of the
 * broken templates, which a report may name, if there are any.
 */
export function showReports(settings: Settings, json: boolean, stdout: Io["stdout"]): void {
  stdout.write(reportsText(settings, json));
  const reports = settings.reports.broken.length;
  const templates = settings.templates.broken.length;
  if (reports + templates === 0) return;
  const counts = [countOf(reports, "report"), countOf(templates, "template")].filter(Boolean);
  throw new CliError({
    code: reports > 0 ? "report-broken" : "template-broken",
    message: `${counts.join(" and ")} ${reports + templates === 1 ? "is" : "are"} broken${settings.templates.broken.some(({ partly }) => partly !== undefined) ? "" : " and cannot be used"}.`,
    settings: folderProblems(settings).map(({ source, message }) => ({ source, message })),
  });
}
