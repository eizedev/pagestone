// The isolated page every job runs in, the print page and the drawing page alike: a fresh browser
// context with every request but data: aborted, a watch for crashes and navigations, and a close
// in any case. Each page adds its own layers on top (print-page.ts, mermaid-page.ts).
import type { Browser, BrowserContextOptions, Page, Route } from "playwright-core";
import { PdfEngineError } from "../pdf-engine.ts";

/** Aborts every request but data:. Chromium serves data: itself, so it rarely reaches the route. */
async function blockRequest(route: Route): Promise<void> {
  if (route.request().url().startsWith("data:")) await route.continue();
  else await route.abort("blockedbyclient");
}

/** What happened to a page during its job. */
interface Watch {
  /** The address the main frame went to, if it left the page. */
  left?: string;
  crashed: boolean;
}

export function watch(page: Page): Watch {
  const seen: Watch = { crashed: false };
  page.on("crash", () => {
    seen.crashed = true;
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) seen.left ??= frame.url();
  });
  return seen;
}

/** The job a page runs, as its errors name it. */
type Job = "printing" | "drawing";

const LEFT: Record<Job, string> = {
  printing: "The document left the print page.",
  drawing: "The drawing page navigated.",
};

/** The error a failed job reports: a crash or a navigation explains the error Playwright gave. */
function jobError(error: unknown, seen: Watch, browser: Browser, job: Job): unknown {
  if (error instanceof PdfEngineError) return error;
  if (seen.crashed || !browser.isConnected()) {
    return new PdfEngineError("crash", `Chromium crashed while ${job}.`, { cause: error });
  }
  if (seen.left !== undefined) {
    return new PdfEngineError("navigation", LEFT[job], { cause: error });
  }
  return error;
}

/**
 * Runs `work` on a fresh page in a context of its own, and closes the context in any case, also
 * one whose page still runs script. A navigation of the page fails the job, also one during the
 * last step: it replaced what the step worked on.
 */
export async function inIsolatedPage<T>(
  browser: Browser,
  options: BrowserContextOptions,
  job: Job,
  work: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext(options);
  let seen: Watch = { crashed: false };
  try {
    await context.route("**/*", blockRequest);
    const page = await context.newPage();
    seen = watch(page);
    const result = await work(page);
    if (seen.left !== undefined) throw new PdfEngineError("navigation", LEFT[job]);
    return result;
  } catch (error) {
    throw jobError(error, seen, browser, job);
  } finally {
    await context.close().catch(() => undefined);
  }
}
