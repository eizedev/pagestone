// The operator's reports from the folder the setting reports.dir names
// (docs/concepts/reports.md): one JSON file for each, named after the report. Everything is read
// and checked once, when an interface reads its settings, as far as a report can be checked
// without its values and its data; a render reads no file. A file that cannot be used is kept as a
// broken report, with every problem in it at its place, and the others are read all the same.
import { extname, join } from "node:path";
import { parseDocument } from "../schema/parse.ts";
import { LIMITS } from "../schema/limits.ts";
import { notJson, type SyntaxFault } from "../schema/syntax.ts";
import type { ReportDescription } from "../schema/types.ts";
import { validateDescription } from "../schema/validate.ts";
import { TEMPLATE_NAME_PATTERN } from "../templates/catalogue.ts";
import type { OfferedTemplates } from "../templates/folder.ts";
import {
  inside,
  namesIn,
  openFolder,
  OperatorFolderError,
  overMost,
  type BrokenEntry,
  shownAt,
  bytesOf,
} from "../util/operator-folder.ts";
import type { StoredReport, StoredReports } from "./stored.ts";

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

const EXTENSION = ".json";
const NAME = new RegExp(TEMPLATE_NAME_PATTERN, "u");

/** Why a file of reports.dir is no report: every problem in it, each at its place in the file. */
class ReportFileError extends Error {
  readonly problems: BrokenEntry["problems"];

  constructor(problems: BrokenEntry["problems"]) {
    super("The file is no report.");
    this.name = "ReportFileError";
    this.problems = problems;
  }
}

/** The report's name from its file's, or undefined where that is no name a request could give. */
function nameOf(file: string): string | undefined {
  const name = file.slice(0, -EXTENSION.length);
  return NAME.test(name) && name.length <= LIMITS.template ? name : undefined;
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

/** The report `name` in the file `real` of `size` bytes, checked; `left` is how many bytes all may still take. */
async function reportIn(
  { real, at, size }: { real: string; at: string; size: number },
  name: string | undefined,
  left: number,
  templates: OfferedTemplates,
): Promise<{ report: StoredReport; bytes: number }> {
  if (name === undefined) {
    throw new OperatorFolderError(
      at,
      `A report's name, the file's without .json, starts with a lower-case letter or a digit, then holds only those, -, _ and dots, at most ${String(LIMITS.template)} characters.`,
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
    Object.hasOwn(catalogue, name) || broken.some((entry) => entry.name === name);
  if (template !== undefined && !known(template)) {
    const message = `No template of this name. Use one of: ${Object.keys(catalogue).join(", ")}.`;
    throw new ReportFileError([{ path: "/template", message }]);
  }
  return result.value;
}

/** The problems of a file that is no report; any other error is thrown on. */
function problemsOf(error: unknown): BrokenEntry["problems"] {
  if (error instanceof ReportFileError) return error.problems;
  if (error instanceof OperatorFolderError) return [{ path: "", message: error.message }];
  throw error;
}

/**
 * The reports in the folder `dir`, absolute or from the working folder, and its broken ones; none
 * for "". Each may name one of `templates`. A folder in it, and a file that is no .json file,
 * is left out. Throws an OperatorFolderError only for a `dir` that cannot be read.
 */
export async function readReportFolder(
  dir: string,
  templates: OfferedTemplates,
): Promise<{ stored: StoredReports; broken: readonly BrokenEntry[] }> {
  const stored = Object.create(null) as Record<string, StoredReport>;
  const broken: BrokenEntry[] = [];
  if (dir === "") return { stored: Object.freeze(stored), broken };
  const folder = await openFolder(dir, "reports.dir");
  const most = REPORT_FOLDER_LIMITS.reports;
  let left = REPORT_FOLDER_LIMITS.totalBytes;
  let files = 0;
  for (const file of await namesIn(folder.root, "")) {
    if (extname(file) !== EXTENSION) continue;
    const at = shownAt(file);
    const name = nameOf(file);
    try {
      const { real, folder: isFolder, size } = await inside(folder, join(folder.root, file), at);
      if (isFolder) continue;
      files += 1;
      if (files > most) {
        broken.push(overMost(at, name, most, "reports"));
        continue;
      }
      const { report, bytes } = await reportIn({ real, at, size }, name, left, templates);
      left -= bytes;
      stored[report.name] = report;
    } catch (error) {
      broken.push({ file: at, name, problems: problemsOf(error) });
    }
  }
  return { stored: Object.freeze(stored), broken: Object.freeze(broken) };
}
