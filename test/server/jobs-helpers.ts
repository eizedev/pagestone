// What the tests of the jobs share: a print that waits until a test lets it finish, and the
// routes of a job asked until it reaches a state.
import type { PdfJob } from "../../src/engine/index.ts";
import { FAKE_PDF, invoice, postJson, type FakeEngine, type Started } from "./helpers.ts";

export type Status = {
  id: string;
  state: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  expiresAt?: string;
  result?: { bytes: number };
  problem?: { code: string; status: number; step?: string };
};

/** What holdPrints gives a test: the print that waits, and whether a job's signal stopped it. */
export interface Held {
  /** Settles once the engine prints the next time. */
  printing(): Promise<void>;
  /** Ends the print that waits with the PDF. */
  finish(): void;
  aborted(): boolean;
}

/** Makes the engine's prints wait until `finish` is called, or the job's signal aborts. */
export function holdPrints(engine: FakeEngine): Held {
  let finish: () => void = () => undefined;
  let aborted = false;
  let started: () => void = () => undefined;
  let printing = new Promise<void>((resolve) => (started = resolve));
  engine.print = (_html: string, job?: PdfJob) =>
    new Promise((resolve, reject) => {
      finish = () => {
        printing = new Promise<void>((next) => (started = next));
        resolve(FAKE_PDF);
      };
      job?.signal?.addEventListener("abort", () => {
        aborted = true;
        reject(job.signal?.reason as Error);
      });
      started();
    });
  return {
    printing: () => printing,
    finish: () => {
      finish();
    },
    aborted: () => aborted,
  };
}

export async function create(running: Started): Promise<Response> {
  return postJson(running.server, "/v1/jobs", invoice());
}

export async function status(running: Started, id: string): Promise<Response> {
  return fetch(new URL(`/v1/jobs/${id}`, running.server.url));
}

/** The status of job `id` once it is in `state`, asked for every few milliseconds. */
export async function until(running: Started, id: string, state: string): Promise<Status> {
  for (let tries = 0; tries < 200; tries += 1) {
    const response = await status(running, id);
    const body = (await response.json()) as Status;
    if (body.state === state) return body;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`job ${id} never became ${state}`);
}
