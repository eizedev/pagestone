// What the jobs answer when they cannot do what a caller asked (jobs.ts): a job that does not
// exist, one that was cancelled, and stored PDFs without room.
import { HttpProblem, type Problem } from "../problem.ts";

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

/** Why a finished job has no PDF when jobs.dir took no file, such as on a full disk. */
export function pdfNotWritten(): Problem {
  return new HttpProblem(503, {
    code: "jobs-store-full",
    detail: "The PDF was not kept: it could not be written to jobs.dir.",
    hint: "Send the request again later, or ask the operator to check jobs.dir.",
  }).problem;
}
