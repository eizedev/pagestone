// The one render of the server: what /v1/render answers with, what the jobs of #32 run
// (jobs/jobs.ts), and what the MCP tools run; and the check /v1/validate runs, which renders
// the blocks without printing, in a place as a render does. A synchronous render waits for a place
// (slots.ts), and the wait counts against its time limit, limits.jobTimeoutMs, so a caller waits at
// most that long for an answer. Past it, the render fails with `job-timeout`, the same code whether
// it was still waiting or already printing. A request that would not finish in time, by the
// renders ahead of it and how long renders take (render-times.ts), is refused at once with 429
// instead, as is one the wait list has no room for. A job waits without a connection, so only its
// render counts against its own limit, jobs.timeoutMs.
import {
  checkRender,
  JobTimeoutError,
  renderOptionsOf,
  renderPdf,
  type Picture,
  type ChromiumEngine,
  type RenderWarning,
  type Settings,
} from "../engine/index.ts";
import type { Sent } from "./body.ts";
import { busy } from "./problem.ts";
import { retryAfter, type RenderTimes } from "./render-times.ts";
import { WaitListFull, type Slots } from "./slots.ts";

/**
 * What every render of a server shares: its engine, its settings with the branding, its places. A
 * render takes the templates and reports from the settings its request was checked with (Sent).
 */
export interface Renderer {
  readonly engine: ChromiumEngine;
  readonly settings: Settings;
  /** The operator's logo for covers without their own, read at the start. */
  readonly logo?: Picture | undefined;
  readonly slots: Slots;
  /** How long its renders take, for the wait a request would have and for Retry-After. */
  readonly times: RenderTimes;
}

/** A finished render: its PDF and the report's warnings, an empty list when there are none. */
export interface Rendered {
  readonly pdf: Uint8Array;
  readonly warnings: readonly RenderWarning[];
}

/**
 * Throws a 429 problem when a synchronous request of `caller` asked for now would find no room in
 * the wait list, or could not finish in time: its wait, estimated from the renders that start
 * before it, and a mean render would pass limits.jobTimeoutMs.
 * The route asks before it reads the body, so a refused request is not read; render asks again.
 */
export function admit({ settings, slots, times }: Renderer, caller: string): void {
  const wait = times.waitMs(slots.ahead(caller), slots.count, slots.full);
  try {
    slots.admit(caller);
  } catch (error) {
    if (error instanceof WaitListFull) throw busy(error.message, retryAfter(wait));
    throw error;
  }
  // a request with a free slot always gets its chance: its render may be smaller than the mean
  if (wait > 0 && wait + times.mean > settings.jobTimeoutMs) {
    throw busy(
      `The request would wait about ${retryAfter(wait)} s for its turn and could not finish within limits.jobTimeoutMs.`,
      retryAfter(wait),
    );
  }
}

/**
 * The PDF of a checked request of `caller`, rendered once it is the caller's turn and a place is
 * free, within the time limit from the moment it was asked for. `signal` aborts the wait when the
 * caller goes away; a render that has started runs to its end, unless `stopRender` says the
 * signal stops it too, as an MCP call its client cancels (decision on #40). Past the limit it fails with a
 * JobTimeoutError. Throws a 429 problem at once when the wait list has no room for it, or when
 * its wait and a mean render would pass the limit.
 */
export function render(
  sent: Sent,
  renderer: Renderer,
  signal: AbortSignal,
  caller: string,
  { stopRender = false }: { stopRender?: boolean } = {},
): Promise<Rendered> {
  return inPlace(renderer, signal, caller, (left) =>
    renderNow(sent, renderer, left, stopRender ? signal : undefined),
  );
}

/**
 * Checks a request of `caller` as render would render it, without printing (checkRender): with a
 * turn, a place and the time limit of a render, since the check reads the data and draws the
 * charts. It is refused with 429 as a render is. Gives the report's warnings. `stopRender` lets
 * the signal stop a check that has started too, as render's does.
 */
export function check(
  { request, contents, report, settings }: Sent,
  renderer: Renderer,
  signal: AbortSignal,
  caller: string,
  { stopRender = false }: { stopRender?: boolean } = {},
): Promise<readonly RenderWarning[]> {
  const { logo } = renderer;
  // the logo as a render has it, so a cover counts it against the budget here too
  const options = { ...renderOptionsOf(settings, report), contents, ...(logo && { logo }) };
  return inPlace(renderer, signal, caller, (left) =>
    checkRender(request, { ...options, timeoutMs: left, ...(stopRender && { signal }) }),
  );
}

/** `work` once it is the caller's turn and a place is free, with the milliseconds left of the limit. */
async function inPlace<T>(
  renderer: Renderer,
  signal: AbortSignal,
  caller: string,
  work: (left: number) => Promise<T>,
): Promise<T> {
  const { settings, slots } = renderer;
  const limit = settings.jobTimeoutMs;
  admit(renderer, caller);
  const asked = performance.now();
  const timer = new AbortController();
  const timeout = setTimeout(() => {
    timer.abort(new JobTimeoutError("queue", limit));
  }, limit);
  let release: () => void;
  try {
    // admit just checked the bounds, so take finds room for it
    release = await slots.take(AbortSignal.any([timer.signal, signal]), { caller, bounded: true });
  } finally {
    clearTimeout(timeout);
  }
  try {
    // a caller that left while its place came free, or a wait that used all the time
    signal.throwIfAborted();
    const left = Math.floor(limit - (performance.now() - asked));
    if (left < 1) throw new JobTimeoutError("queue", limit);
    return await work(left);
  } catch (error) {
    // the limit the operator set, not the time that was left of it
    if (error instanceof JobTimeoutError) throw new JobTimeoutError(error.step, limit);
    throw error;
  } finally {
    release();
  }
}

/**
 * The PDF of a checked request with the settings it was checked with and the server's logo, rendered at once
 * within `timeoutMs`, with its warnings. `signal` stops it, as the time limit does: a job its
 * caller cancels.
 */
export async function renderNow(
  { request, contents, report, settings }: Sent,
  { engine, logo, times }: Renderer,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Rendered> {
  const started = performance.now();
  let warnings: readonly RenderWarning[] = [];
  try {
    const pdf = await renderPdf(request, {
      ...renderOptionsOf(settings, report),
      timeoutMs,
      engine,
      mermaid: engine,
      contents,
      onWarnings: (found) => {
        warnings = found;
      },
      ...(logo === undefined ? {} : { logo }),
      ...(signal === undefined ? {} : { signal }),
    });
    times.record(performance.now() - started);
    return { pdf, warnings };
  } catch (error) {
    // a render that hit the limit held its slot that long too: left out, the mean would be too
    // low under overload, and so would Retry-After (#314)
    if (error instanceof JobTimeoutError) times.recordTimedOut(performance.now() - started);
    throw error;
  }
}
