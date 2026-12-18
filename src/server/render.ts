// The one render of the server: what /v1/render answers with, and what the jobs of #32 and the
// MCP server will run. A render waits for a place (slots.ts), and the wait counts against its time
// limit, limits.jobTimeoutMs, so a caller waits at most that long for an answer. Past it, the
// render fails with `job-timeout`, the same code whether it was still waiting or already printing.
import {
  JobTimeoutError,
  renderOptionsOf,
  renderPdf,
  type Branding,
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
  readonly slots: Slots;
}

/**
 * The PDF of a checked request, rendered once a place is free and within the time limit from the
 * moment it was asked for. `signal` aborts the wait when the caller goes away.
 */
export async function render(
  { request, contents }: Sent,
  { engine, settings, branding, slots }: Renderer,
  signal: AbortSignal,
): Promise<Uint8Array> {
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
    // the time left after the wait, at least a millisecond, as renderPdf takes no less
    const left = Math.max(1, Math.floor(limit - (performance.now() - asked)));
    return await renderPdf(request, {
      ...renderOptionsOf(settings),
      timeoutMs: left,
      engine,
      mermaid: engine,
      contents,
      branding,
    });
  } catch (error) {
    // the limit the operator set, not the time that was left of it
    if (error instanceof JobTimeoutError) throw new JobTimeoutError(error.step, limit);
    throw error;
  } finally {
    release();
  }
}
