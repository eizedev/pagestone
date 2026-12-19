// The requests of the capacity measurement (scripts/capacity.ts): a render, a long render that may
// take longer than fetch waits, and a job followed to its end, each noted as what came back and
// when. A scenario names the settings of its server and the requests it sends at once.
import { request } from "node:http";
import type { Seen } from "./capacity-summary.ts";

/** A scenario: the settings of its server, and its requests, sent at once. */
export interface Scenario {
  readonly env: readonly string[];
  readonly send: (url: string) => Promise<Seen>[];
  /** The image to run instead of the one given with --image, such as one with raised limits. */
  readonly image?: string;
}

/** A request whose connection broke, such as one to a container that was killed: status 0. */
export const broken = (error: unknown): Seen => ({
  status: 0,
  firstByteMs: 0,
  totalMs: 0,
  bytes: 0,
  retryAfter: null,
  code: error instanceof Error ? error.message : "failed",
});

/** Sends `body` to `path` and notes what came back and when. */
export async function send(url: string, path: string, body: string): Promise<Seen> {
  const begun = performance.now();
  const response = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  const firstByteMs = performance.now() - begun;
  const bytes = (await response.arrayBuffer()).byteLength;
  return {
    status: response.status,
    firstByteMs: Math.round(firstByteMs),
    totalMs: Math.round(performance.now() - begun),
    bytes,
    retryAfter: response.headers.get("retry-after"),
  };
}

/** The `code` of a problem answer, or nothing for a PDF or an answer that is no problem. */
function codeOf(status: number, answer: Buffer): string | undefined {
  if (status === 200) return undefined;
  try {
    return (JSON.parse(answer.toString("utf8")) as { code?: string }).code;
  } catch {
    return undefined;
  }
}

/**
 * Renders `body` with node:http, which waits for the answer as long as it takes: fetch gives up on
 * an answer whose headers take more than 300 s. A problem's `code` comes back with it.
 */
export function render(url: string, body: string | Buffer): Promise<Seen> {
  const begun = performance.now();
  return new Promise((resolve, reject) => {
    const sent = request(`${url}/v1/render`, {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
    });
    sent.on("error", reject);
    sent.on("response", (response) => {
      const firstByteMs = Math.round(performance.now() - begun);
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(part));
      response.on("error", reject);
      response.on("end", () => {
        const answer = Buffer.concat(parts);
        const status = response.statusCode ?? 0;
        const code = codeOf(status, answer);
        const retry = response.headers["retry-after"];
        resolve({
          status,
          firstByteMs,
          totalMs: Math.round(performance.now() - begun),
          bytes: answer.byteLength,
          retryAfter: retry ?? null,
          ...(code === undefined ? {} : { code }),
        });
      });
    });
    sent.end(body);
  });
}

/** Sends a job, then asks for its status until it finished; the time is to its end. */
export async function job(url: string, body: string): Promise<Seen> {
  const begun = performance.now();
  const created = await fetch(`${url}/v1/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  const answer = (await created.json()) as { id?: string; code?: string };
  const seen = (status: number, code?: string): Seen => ({
    status,
    firstByteMs: 0,
    totalMs: Math.round(performance.now() - begun),
    bytes: 0,
    retryAfter: created.headers.get("retry-after"),
    ...(code === undefined ? {} : { code }),
  });
  if (created.status !== 202 || answer.id === undefined) return seen(created.status, answer.code);
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const status = (await (await fetch(`${url}/v1/jobs/${answer.id}`)).json()) as {
      state: string;
      problem?: { code?: string };
    };
    if (["succeeded", "failed", "cancelled"].includes(status.state)) {
      if (status.state === "succeeded") return seen(200);
      return seen(500, status.problem?.code ?? status.state);
    }
  }
}
