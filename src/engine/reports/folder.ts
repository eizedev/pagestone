// The operator's reports from the folder the setting reports.dir names
// (docs/concepts/reports.md): one JSON file for each, named after the report. Everything is read
// and checked when an interface reads its settings, and again when a server sees a change, as far as
// a report can be checked without its values and its data; a render reads no file. A file that cannot be used is kept as a
// broken report, with every problem in it at its place, and the others are read all the same.
import { isDeepStrictEqual } from "node:util";
import { parseDocument } from "../schema/parse.ts";
import { notJson, type SyntaxFault } from "../schema/syntax.ts";
import type { ReportDescription } from "../schema/types.ts";
import { validateDescription } from "../schema/validate.ts";
import type { OfferedTemplates } from "../templates/folder.ts";
import {
  brokenBy,
  brokenNamed,
  byName,
  bytesOf,
  knownFirst,
  lastOf,
  openFolder,
  OperatorFolderError,
  overMost,
  type BrokenEntry,
} from "../util/operator-folder.ts";
import { findReports, type ReportFile } from "./find.ts";
import { REPORT_NAME_RULE } from "./name.ts";
import { storedReport, type StoredReport, type StoredReports } from "./stored.ts";

const MIB = 1024 * 1024;

/** The limits of what is read from reports.dir, each checked before what it counts is read. */
export const REPORT_FOLDER_LIMITS = Object.freeze({
  /** Files in the folder, one for each report. */
  reports: 256,
  /** Bytes of one file: room for the largest picture a block may hold, as base64. */
  reportBytes: 16 * MIB,
  /** Bytes of all files together: they stay in memory. */
  totalBytes: 64 * MIB,
});

/** Why a file of reports.dir is no report: every problem in it, each at its place in the file. */
class ReportFileError extends Error {
  readonly problems: BrokenEntry["problems"];

  constructor(problems: BrokenEntry["problems"]) {
    super("The file is no report.");
    this.name = "ReportFileError";
    this.problems = problems;
  }
}

/** The fields that name a data set or a column, `columns` with a list of names; also a chart's `value`. */
const NAMING = new Set(["name", "data", "column", "columns", "category", "x", "y"]);

const isChart = (node: object): boolean => "type" in node && node.type === "chart";

/**
 * Freezes a description, whole, and gives the names in it: the texts of the fields NAMING lists,
 * and every text and key of a pivot's `view`, which names columns in many places. `naming` says
 * whether `node` stands in such a field. Its depth is bounded by the check before.
 * @internal exported for its test, which compares NAMING with the schema
 */
export function sealed(node: unknown, names = new Set<string>(), naming = false, view = false) {
  if (typeof node === "string" && (naming || view)) names.add(node);
  if (typeof node !== "object" || node === null) return names;
  const list = Array.isArray(node);
  // elsewhere a value is a text that prints, such as a key figure's
  const isName = (key: string) => NAMING.has(key) || (key === "value" && isChart(node));
  for (const [key, value] of Object.entries(node) as [string, unknown][]) {
    if (view) names.add(key);
    sealed(value, names, list ? naming : isName(key), view || key === "view");
  }
  Object.freeze(node);
  return names;
}

const faultMessage = (fault: SyntaxFault): string =>
  fault.kind === "empty" ? "The file is empty." : notJson("The file", fault).message;

/** The report in a file, checked; `left` is how many bytes all may still take. */
async function reportIn(
  { real, at, size, name }: ReportFile,
  left: number,
  templates: OfferedTemplates,
): Promise<{ report: StoredReport; bytes: number }> {
  if (name === undefined) {
    throw new OperatorFolderError(
      at,
      `A report's name, the file's without .json, ${REPORT_NAME_RULE}.`,
    );
  }
  const { reportBytes, totalBytes } = REPORT_FOLDER_LIMITS;
  const bytes = await bytesOf(
    real,
    Math.min(reportBytes, left),
    at,
    left < reportBytes && size <= reportBytes
      ? `It is not loaded: with it, the reports have more than ${String(totalBytes)} bytes together.`
      : `It has more than ${String(reportBytes)} bytes.`,
  );
  const parsed = parseDocument(bytes);
  if ("code" in parsed) {
    const problems =
      parsed.code === "request-invalid"
        ? parsed.errors
        : [{ path: "", message: faultMessage(parsed.fault) }];
    throw new ReportFileError(problems);
  }
  const description = checked(parsed.document, templates);
  const names = sealed(description);
  return { report: Object.freeze({ name, description, names }), bytes: bytes.length };
}

/**
 * The description in `document`, or a ReportFileError. Its template is one the operator offers or a
 * broken one: that one's problem is the template's, and a request for the report names it.
 */
function checked(document: unknown, { catalogue, broken }: OfferedTemplates): ReportDescription {
  const result = validateDescription(document);
  if (!result.valid) {
    const problems = result.errors.map(({ path, message, hint }) => ({
      path,
      message: hint === "" ? message : `${message} ${hint}`,
    }));
    throw new ReportFileError(problems);
  }
  const { template } = result.value;
  const known = (name: string) =>
    Object.hasOwn(catalogue, name) || brokenNamed(broken, name) !== undefined;
  if (template !== undefined && !known(template)) {
    const message = `No template of this name. Use one of: ${Object.keys(catalogue).join(", ")}.`;
    throw new ReportFileError([{ path: "/template", message }]);
  }
  return result.value;
}

/** The entry of a file that is no report; any other error is thrown on. */
const brokenFile = (error: unknown, { at: file, name }: ReportFile): BrokenEntry =>
  error instanceof ReportFileError
    ? { file, name, problems: error.problems }
    : brokenBy(error, name);

/** The reports of a folder that requests may name, and the entries of it that cannot be used. */
export interface OfferedReports {
  readonly stored: StoredReports;
  readonly broken: readonly BrokenEntry[];
}

/**
 * The reports in the folder `dir`, absolute or from the working folder, and in the folders in it,
 * and the broken ones; none for "". Each may name one of `templates`. Any other file is left out.
 * Of `last`, the reports before, a broken one stays as it was, and so does one whose template is
 * broken now, while the template it had then still prints; an unchanged one is the same object.
 * Throws an OperatorFolderError only for a `dir` that cannot be read.
 */
export async function readReportFolder(
  dir: string,
  templates: OfferedTemplates,
  last: StoredReports = {},
): Promise<OfferedReports> {
  const stored = new Map<string, StoredReport>();
  if (dir === "") return { stored: byName(stored), broken: [] };
  const prints = ({ description: { template } }: StoredReport) =>
    template === undefined || Object.hasOwn(templates.catalogue, template);
  const folder = await openFolder(dir, "reports.dir");
  const { files, broken } = await findReports(folder, (area) =>
    Object.keys(last).some((name) => name.startsWith(`${area}/`)),
  );
  const { reports: most, totalBytes } = REPORT_FOLDER_LIMITS;
  let left = totalBytes;
  for (const [index, file] of knownFirst(files, last, ({ name }) => name).entries()) {
    if (index >= most) {
      broken.push(overMost(file.at, file.name, most, "reports"));
      continue;
    }
    try {
      const { report, bytes } = await reportIn(file, left, templates);
      left -= bytes;
      const before = storedReport(last, report.name);
      const stays =
        before !== undefined &&
        (isDeepStrictEqual(before.description, report.description) ||
          (!prints(report) && prints(before)));
      stored.set(report.name, stays ? before : report);
    } catch (error) {
      broken.push(brokenFile(error, file));
    }
  }
  for (const name of broken.flatMap((entry) => lastOf(entry, last))) {
    const before = storedReport(last, name);
    if (before !== undefined && prints(before)) stored.set(name, before);
  }
  broken.sort((a, b) => (a.file < b.file ? -1 : 1));
  return { stored: byName(stored), broken: Object.freeze(broken) };
}
