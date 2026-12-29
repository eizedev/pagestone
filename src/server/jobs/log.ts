// The log line of a job that finished (docs/reference/operations.md#events): the event `job`, its
// id, its state, its problem's code, place (log-path.ts) and step, the system's error code of a
// PDF jobs.dir did not take, the report on the server it printed, its warnings' codes and how long it took, never anything of its
// request. The request that created it has a line of its own with the same jobId.
import type { Level, Log } from "../log.ts";
import { problemFields } from "../log-path.ts";
import { warningCodes } from "../warnings.ts";
import type { JobRecord } from "./store.ts";

/** The level of a finished job's line: as a request's by the status of its problem. */
function levelOf({ state, problem }: JobRecord): Level {
  if (state !== "failed") return "info";
  return (problem?.status ?? 500) >= 500 ? "error" : "warn";
}

/** Writes the line of a job that finished: succeeded, failed or cancelled. */
export function logJob(log: Log, record: JobRecord): void {
  const fields = record.problem === undefined ? undefined : problemFields(record.problem);
  const code = fields === undefined ? "" : ` ${fields.code}`;
  log.write(levelOf(record), "job", `job ${record.state}${code}`, {
    jobId: record.id,
    report: record.report,
    state: record.state,
    outcome: record.state === "failed" ? "error" : "ok",
    ...fields,
    error: record.systemError,
    warnings: warningCodes(record.warnings ?? record.problem?.warnings),
    ms: record.finishedAt === undefined ? undefined : record.finishedAt - record.createdAt,
  });
}
