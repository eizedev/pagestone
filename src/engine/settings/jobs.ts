// The job settings of the REST server (#32): how long a job may render, how long and where its PDF
// is kept, and how many jobs there may be. The table of every setting is settings.ts; the server's
// jobs use these (src/server/jobs/jobs.ts).
import { JOB_LIMITS } from "../job.ts";

/** The jobs of the REST server: their time, how long a result is kept, and where, and how many. */
export interface JobSettings {
  /** The most milliseconds one job may render, from the moment it starts. */
  readonly timeoutMs: number;
  /** How long a finished job and its PDF are kept, from the moment it finished. */
  readonly ttlMs: number;
  /**
   * The folder of the PDFs, made absolute by the check; empty for one under the system's temporary
   * folder.
   */
  readonly dir: string;
  /** Jobs that wait for a place to render. */
  readonly maxQueued: number;
  /** The bytes of all stored PDFs together. */
  readonly maxStoredBytes: number;
  /** Jobs one owner holds at a time, whatever their state, apart from the linked PDFs. */
  readonly maxPerOwner: number;
  /**
   * PDFs of the MCP tool render_report over HTTP one owner holds at a time: each is kept as a
   * finished job for its download link only, for the link's hour.
   */
  readonly maxLinkedPerOwner: number;
}

/**
 * The jobs of the REST server without a setting (docs/reference/rest-api.md, "Jobs"; the
 * measurement behind them: docs/reference/operations.md#capacity). A job is for a report too slow
 * for a waiting connection, so it gets five times the 60 s of a synchronous render. A result is
 * kept one hour (#32). The counts bound what grows with the jobs: a waiting job keeps its request
 * in the jobs' folder, up to limits.requestBytes and the description of the report it names, and
 * the stored PDFs take 256 MiB at most, room for one PDF at the limit of the PDF check. In the
 * container image both are in its temporary folder, which is memory, so they count against the
 * container's memory limit.
 */
export const JOB_DEFAULTS: JobSettings = {
  timeoutMs: 5 * JOB_LIMITS.timeoutMs,
  ttlMs: 60 * 60 * 1000,
  dir: "",
  maxQueued: 20,
  maxStoredBytes: 256 * 1024 * 1024,
  maxPerOwner: 10,
  // a model that renders, reads and renders again needs a few at once, not a job list's worth
  maxLinkedPerOwner: 5,
};

/** Where the jobs' settings are explained. */
export const JOBS_DOCS = "reference/rest-api.md#jobs";
