// The reports an operator keeps on the server, by name: and what a request that names one becomes.
// folder.ts reads them from reports.dir, list.ts makes the list of them. A name is looked up as an
// own property of a map without a prototype, as a template's is.
import type { SchemaError } from "../schema/errors.ts";
import { LIMITS } from "../schema/limits.ts";
import type { DataSet, RenderRequest, ReportDescription, SentRequest } from "../schema/types.ts";
import type { BrokenEntry } from "../util/operator-folder.ts";
import { isPlainObject } from "../util/plain-object.ts";
import { namesSuffix } from "../problem-names.ts";

/** A report on the server: its description, checked and frozen, since every request shares it. */
export interface StoredReport {
  readonly name: string;
  readonly description: ReportDescription;
  /**
   * The names in the description, of its data sets and columns: a problem may name these
   * to a caller, also without render.namesInProblems. They are the operator's, never the data's.
   */
  readonly names: ReadonlySet<string>;
  /** Of an uploaded report: which of its versions this is. */
  readonly version?: number;
}

/** The reports by name, in a map without a prototype. */
export type StoredReports = Readonly<Record<string, StoredReport>>;

/** The report of a name, or undefined. */
export const storedReport = (
  reports: StoredReports | undefined,
  name: string | undefined,
): StoredReport | undefined =>
  reports !== undefined && name !== undefined && Object.hasOwn(reports, name)
    ? reports[name]
    : undefined;

/** Whether a document names its report instead of holding it. */
export const namesReport = (document: unknown): document is SentRequest & { report: string } =>
  isPlainObject(document) && typeof document.report === "string";

const error = (path: string, code: string, message: string, hint: string): SchemaError => ({
  path,
  schemaPath: "",
  code,
  message,
  hint,
});

/** The fields of a request, and of its data sets, that the description alone decides. */
const FIXED = ["locale"] as const;
const FIXED_IN_DATA = ["minRows", "types"] as const;

/** One error per field a request that names its report may not send, read before the schema. */
export function fixedErrors(document: SentRequest): SchemaError[] {
  const fixed = (path: string) =>
    error(
      path,
      "report-field-fixed",
      "Is decided by the report on the server.",
      "Remove it. With the name of a report, a request gives values, template, failOn, and for each data set its name, format, delimiter, decimal, header and content.",
    );
  const data: unknown = document.data;
  // no more than a request may have: the schema refuses the rest
  const sets: unknown[] = Array.isArray(data) ? data.slice(0, LIMITS.dataSets) : [];
  return [
    ...FIXED.filter((field) => Object.hasOwn(document, field)).map((field) => fixed(`/${field}`)),
    ...sets.flatMap((set, index) =>
      FIXED_IN_DATA.filter((field) => isPlainObject(set) && Object.hasOwn(set, field)).map(
        (field) => fixed(`/data/${String(index)}/${field}`),
      ),
    ),
  ];
}

/** The error of a report sent as a text that holds its JSON, which would read as a wrong name. */
export const reportAsText = ({ report }: { report: string }): SchemaError | undefined =>
  report.trimStart().startsWith("{")
    ? error(
        "/report",
        "type",
        "Must be an object, not a text that holds one.",
        "Send the report as a JSON object, or the name of a report on the server.",
      )
    : undefined;

/** The error of a name no report has; the message leaves the name out. */
export const unknownReport = (): SchemaError =>
  error(
    "/report",
    "report-unknown",
    "The server has no report of this name.",
    "Use a name from the list of reports: GET /v1/reports, the MCP tool list_reports or the command `reports`.",
  );

/** The error of a version that `stored`, the report of the request's name, does not have. */
export function versionUnknown(
  { reportVersion }: SentRequest,
  { version }: StoredReport,
): SchemaError | undefined {
  if (reportVersion === undefined || reportVersion === version) return undefined;
  const [message, hint] =
    version === undefined
      ? ["The report has no versions: it is the operator's.", "Leave out reportVersion."]
      : [
          "The report has no such version, or has it no longer.",
          `Leave out reportVersion for the newest, version ${String(version)}, or use one of those the report still has.`,
        ];
  return error("/reportVersion", "report-version-unknown", message, hint);
}

/** The error of a version beside a whole report. */
export const versionWithoutName = (): SchemaError =>
  error(
    "/reportVersion",
    "report-version-unknown",
    "Is only for a report named by its name.",
    "Leave out reportVersion, or give the name of an uploaded report.",
  );

/**
 * The errors of a name whose report is broken, one for each problem in its file. A description is no
 * secret from who may render (decision 0015), so a caller can tell the operator what is wrong.
 */
export const brokenReport = ({ problems, uploaded }: BrokenEntry): SchemaError[] =>
  problems.map(({ path, message }) =>
    error(
      "/report",
      "report-broken",
      `The report on the server is broken${path === "" ? "" : `, at ${path} of its file`}: ${message}`,
      uploaded === true
        ? "Whoever uploaded it has to correct it. Other reports still print."
        : "Tell the operator of the server, who has to correct the file. Other reports still print.",
    ),
  );

/** One error per data set of a request that the report does not have. */
export function dataUnknown(
  { data = [] }: SentRequest,
  { description }: StoredReport,
  named: boolean | undefined,
): SchemaError[] {
  const known = (description.data ?? []).map(({ name }) => name);
  const hint =
    known.length === 0
      ? "Remove it: the report takes no data."
      : `Use the names the report has: ${known.join(", ")}.`;
  return data.flatMap(({ name }, index) => {
    if (known.includes(name)) return [];
    const message = `Is a data set the report does not have.${namesSuffix(named, [], name)}`;
    return [error(`/data/${String(index)}/name`, "report-data-unknown", message, hint)];
  });
}

/** The template `sent` with a request, over the one the description names. */
function templateOver(sent: SentRequest["template"], described: string | undefined) {
  if (typeof sent !== "object") return sent ?? described;
  return described === undefined ? sent : { extends: described, ...sent };
}

/**
 * The whole request a request that names `stored` stands for. A data set it sends keeps its place,
 * so a problem's path points at it. The template it names wins over the description's,
 * and one it sends as content extends the description's unless it says another. What it says of how it is written wins, field by field, and the
 * description says the rest; its checks stay the description's, since fixedErrors let none through. The data sets it leaves out follow, read as the description says.
 */
export function describedRequest(sent: SentRequest, { description }: StoredReport): RenderRequest {
  const { report, locale, data = [] } = description;
  const given = sent.data ?? [];
  const described = (set: DataSet): DataSet => {
    const own = data.find(({ name }) => name === set.name);
    if (own?.format === set.format) return { ...own, ...set };
    // in another format, a delimiter and a header say nothing, the mark of numbers in text does
    const { decimal, minRows, types } = own ?? {};
    return {
      ...(decimal !== undefined && { decimal }),
      ...set,
      ...(minRows !== undefined && { minRows }),
      ...(types !== undefined && { types }),
    };
  };
  const names = new Set(given.map(({ name }) => name));
  const { schemaVersion, values, failOn } = sent;
  const template = templateOver(sent.template, description.template);
  return {
    schemaVersion,
    report,
    ...(values !== undefined && { values }),
    ...(template !== undefined && { template }),
    data: [...given.map(described), ...data.filter(({ name }) => !names.has(name))],
    ...(locale !== undefined && { locale }),
    ...(failOn !== undefined && { failOn }),
  };
}
