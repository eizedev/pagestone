// The MCP tools' service for the uploaded reports, bound to one caller: the same changes, checks and
// rights as REST (../reports/changes.ts), with the report as JSON in place of a file.
import {
  isReportName,
  REPORT_FOLDER_LIMITS,
  REPORT_NAME_RULE,
  type BroughtBack,
} from "../../engine/index.ts";
import type { McpUploads } from "../../mcp/index.ts";
import type { ReportCaller } from "../reports/access.ts";
import type { ReportChanges } from "../reports/changes.ts";
import { fileTooLarge, invalid, notFound } from "../reports/problems.ts";
import type { Uploads } from "../reports/routes.ts";
import { trashForModel } from "./list.ts";
import type { McpCaller, outcome } from "./service.ts";

/** The file of a report a model sent: laid out for a person who reads it later. */
function fileOf(report: unknown): Uint8Array {
  const bytes = new TextEncoder().encode(`${JSON.stringify(report, null, 2)}\n`);
  const { reportBytes } = REPORT_FOLDER_LIMITS;
  if (bytes.byteLength > reportBytes) throw fileTooLarge(reportBytes);
  return bytes;
}

/** A report as a model reads it: its content as JSON, with the versions there are. */
async function readReport(
  changes: ReportChanges,
  caller: ReportCaller,
  name: string,
  wanted: number | undefined,
) {
  const { body, version } = await changes.read(caller, name, wanted);
  const versions = await changes.versions(caller, name);
  const report = JSON.parse(new TextDecoder().decode(body)) as object;
  return { name, version, report, versions };
}

/** The uploaded reports for the caller `at`; `answer` makes a problem of what a call throws. */
export function uploadsFor(
  { changes }: Uploads,
  at: McpCaller,
  answer: <T>(work: () => Promise<T>) => ReturnType<typeof outcome<T>>,
): McpUploads {
  const caller = at.reports;
  /** Answers with `work` on the report `name`, which the log names once it succeeded. */
  const on = <T>(name: string, work: () => Promise<T>) =>
    answer(async () => {
      // no report ever had such a name
      if (!isReportName(name)) throw notFound();
      const value = await work();
      at.named(name);
      return value;
    });
  const change = <T extends BroughtBack>(name: string, work: () => Promise<T>) =>
    on(name, async () => {
      const summary = await work();
      at.warned(summary.warnings ?? []);
      return summary;
    });
  return {
    read: (name, wanted) => on(name, () => readReport(changes, caller, name, wanted)),
    create: (name, report) =>
      answer(async () => {
        if (!isReportName(name)) {
          throw invalid(
            "The name cannot be the name of a report.",
            `A name, and the area before a "/", ${REPORT_NAME_RULE}.`,
          );
        }
        // sharing is a tool of its own, which a careful client asks its user about
        const summary = await changes.create(caller, name, fileOf(report), false);
        at.named(name);
        at.warned(summary.warnings ?? []);
        return summary;
      }),
    replace: (name, report, basedOn) =>
      change(name, async () => changes.replace(caller, name, fileOf(report), basedOn)),
    share: (name, shared) => change(name, () => changes.share(caller, name, shared)),
    takeOver: (name, version) => change(name, () => changes.takeOver(caller, name, version)),
    remove: (name) =>
      on(name, async () => {
        // what nobody can undo is no tool
        await changes.remove(caller, name, false);
        return { name, done: "deleted" as const };
      }),
    trash: () => answer(async () => trashForModel(await changes.trash(caller))),
    bringBack: (name) => change(name, () => changes.bringBack(caller, name)),
  };
}
