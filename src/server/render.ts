// The one render of the server: what /v1/render answers with, what the jobs of #32 run
// (jobs/jobs.ts), and what the MCP server will run. A synchronous render waits for a place
// (slots.ts), and the wait counts against its time limit, limits.jobTimeoutMs, so a caller waits at
// most that long for an answer. Past it, the render fails with `job-timeout`, the same code whether
// it was still waiting or already printing. A job waits without a connection, so only its render
// counts against its own limit, jobs.timeoutMs.
import {
  JobTimeoutError,
  renderOptionsOf,
  renderPdf,
  type Branding,
  type Picture,
  type ChromiumEngine,
  type Settings,
} from "../engine/index.ts";
import type { Sent } from "./body.ts";
import type { Slots } from "./slots.ts";

/** What every render of a server shares: its engine, its settings, its branding, its places. */
export interface Renderer {
  readonly engine: ChromiumEngine;
  readonly settings: Settings;
  readonly branding: Branding;
  /** The operator's logo for covers without their own, read at the start. */
  readonly logo?: Picture | undefined;
  readonly slots: Slots;
}

/**
 * The PDF of a checked request, rendered once a place is free and within the time limit from the
 * moment it was asked for. `signal` aborts the wait when the caller goes away; a render that has
 * started runs to its end. Past the limit it fails with a JobTimeoutError.
 */
export async function render(
  sent: Sent,
  renderer: Renderer,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const { settings, slots } = renderer;
  const limit = settings.jobTimeoutMs;
  const asked = performance.now();
  const timer = new AbortController();
  const timeout = setTimeout(() => {
    timer.abort(new JobTimeoutError("queue", limit));
  }, limit);
  let release: () => void;
  try {
    release = await slots.take(AbortSignal.any([timer.signal, signal]));
  } finally {
    clearTimeout(timeout);
  }
  try {
    // a caller that left while its place came free, or a wait that used all the time
    signal.throwIfAborted();
    const left = Math.floor(limit - (performance.now() - asked));
    if (left < 1) throw new JobTimeoutError("queue", limit);
    return await renderNow(sent, renderer, left);
  } catch (error) {
    // the limit the operator set, not the time that was left of it
    if (error instanceof JobTimeoutError) throw new JobTimeoutError(error.step, limit);
    throw error;
  } finally {
    release();
  }
}

/**
 * The PDF of a checked request with the server's settings, branding and logo, rendered at once
 * within `timeoutMs`. `signal` stops it, as the time limit does: a job its caller cancels.
 */
export function renderNow(
  { request, contents }: Sent,
  { engine, settings, branding, logo }: Renderer,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  return renderPdf(request, {
    ...renderOptionsOf(settings),
    timeoutMs,
    engine,
    mermaid: engine,
    contents,
    branding,
    ...(logo === undefined ? {} : { logo }),
    ...(signal === undefined ? {} : { signal }),
  });
}
