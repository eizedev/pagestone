// What the jobs answer when they cannot do what a caller asked (jobs.ts): a job that does not
// exist, one that was cancelled, one while the server stops, and stored PDFs without room or a PDF
// jobs.dir did not take.
import { HttpProblem, systemErrorOf, type Problem } from "../problem.ts";
import type { JobChange } from "./store.ts";

/** Why a job stopped before its end: its owner cancelled it, or the server stops. */
export class JobCancelled extends Error {
  constructor() {
    super("The job was cancelled.");
    this.name = "JobCancelled";
  }
}

/** The answer to a job that does not exist, or is not the caller's: the same, so nothing leaks. */
export const notFound = () =>
  new HttpProblem(404, { code: "job-not-found", detail: "There is no such job." });

/** The answer to a new job while the server stops. */
export const stopping = () =>
  new HttpProblem(503, { code: "stopping", detail: "The server is stopping." });

/** What frees room taken by the caller's jobs: a finished job's PDF counts until it expires. */
export const REMOVE_HINT =
  "A finished job frees its room once it is removed or expires, a waiting one once it ends.";

/** Why a finished job has no PDF when the stored PDFs had no room for it. */
export function storeFull(): Problem {
  return new HttpProblem(503, {
    code: "jobs-store-full",
    detail: "The PDF was not kept: the stored PDFs take all of jobs.maxStoredBytes.",
    hint: "Send the request again later, or remove finished jobs with DELETE.",
  }).problem;
}

/**
 * The answer to a new job whose request jobs.dir did not take, such as on a full disk: the job was
 * never created. It carries the system's error code for the request's log line.
 */
export function requestNotKept(error: unknown): HttpProblem {
  const fields = {
    code: "jobs-store-full",
    detail: "The job was not created: its request could not be kept in jobs.dir.",
    hint: "Send the request again later, or ask the operator to check jobs.dir.",
  } as const;
  return new HttpProblem(503, fields, {}, systemErrorOf(error));
}

/**
 * How a job ends whose PDF jobs.dir did not take, such as on a full disk: failed with
 * jobs-store-full, and with the system's error code for the operator's log.
 */
export function pdfNotKept(error: unknown): JobChange {
  const problem = new HttpProblem(503, {
    code: "jobs-store-full",
    detail: "The PDF was not kept: it could not be written to jobs.dir.",
    hint: "Send the request again later, or ask the operator to check jobs.dir.",
  }).problem;
  const systemError = systemErrorOf(error);
  return { state: "failed", problem, ...(systemError === undefined ? {} : { systemError }) };
}
