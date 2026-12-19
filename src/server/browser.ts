// The print browser at the server's start (decision 0007). The server never downloads during a
// request: with the setting browser.autoInstall it installs a missing or outdated print browser at
// its start, before it reports ready; without it, it stops and its log says how to install it.
import {
  BrowserInstallError,
  buildName,
  installPrintBrowser,
  installWays,
  missingMessage,
  PdfEngineError,
  printBrowser,
  type ChromiumEngine,
  type PrintBrowser,
  type Settings,
} from "../engine/index.ts";
import type { Log } from "./log.ts";

/** The steps of prepareBrowser, which a test replaces. */
export interface BrowserSteps {
  readonly printBrowser: () => PrintBrowser;
  readonly installPrintBrowser: (env: NodeJS.ProcessEnv) => Promise<readonly string[]>;
}

/** The real steps: the folder of this process and Playwright's installer. */
export const BROWSER_STEPS: BrowserSteps = {
  printBrowser,
  installPrintBrowser: (env) => installPrintBrowser(env),
};

/** The error of a missing print browser, with every way to install it, for the stop's log line. */
function missingError(browser: PrintBrowser): PdfEngineError {
  const ways = installWays(
    "set browser.autoInstall to true (PAGESTONE_BROWSER_AUTO_INSTALL=true), and the server installs it at its start",
  );
  const looked = `The server looked for it in ${browser.folder.path}.`;
  const message = `${missingMessage(browser)} ${looked} Install it in one of these ways: ${ways.join("; ")}.`;
  return new PdfEngineError("browser-missing", message);
}

/**
 * Makes sure the print browser is installed before the server starts it: nothing to do when it is;
 * with browser.autoInstall it installs it, with a line before and after; else it rejects with
 * `browser-missing`. A failed install rejects with a BrowserInstallError.
 */
export async function prepareBrowser(
  { settings, log, env }: { settings: Settings; log: Log; env: NodeJS.ProcessEnv },
  steps: BrowserSteps = BROWSER_STEPS,
): Promise<void> {
  const browser = steps.printBrowser();
  if (browser.state === "installed") return;
  if (!settings.browser.autoInstall) throw missingError(browser);
  const build = buildName(browser.build);
  log.write(
    "info",
    "browser_install",
    `installing the print browser ${build}, as browser.autoInstall says`,
    { build, folder: browser.folder.path },
    true,
  );
  const removed = await steps.installPrintBrowser(env);
  log.write(
    "info",
    "browser_installed",
    `the print browser ${build} is installed`,
    { build, removed: removed.join(",") },
    true,
  );
}

/** The message and code of a failed install, for the stop's log line; undefined for another error. */
export function installProblem(error: unknown): { message: string; code: string } | undefined {
  if (!(error instanceof BrowserInstallError)) return undefined;
  return { message: `${error.message} ${error.hint}`, code: error.code };
}

/** Waits for `gate`, or rejects with the job's reason once its signal aborts. */
function waitFor(gate: Promise<unknown>, signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) return gate.then(() => undefined);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      reject(signal.reason as Error);
    };
    signal.addEventListener("abort", abort, { once: true });
    void gate.then(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    });
  });
}

/**
 * The engine behind a gate that opens once the print browser is prepared. A request that comes
 * while the server installs the browser waits there, within its job's time limit, rather than
 * start the engine early: a start that fails for want of the browser is remembered by the engine
 * for up to a minute, and would make the start after the install fail too.
 */
export function gatedEngine(engine: ChromiumEngine): { engine: ChromiumEngine; open: () => void } {
  const { promise: gate, resolve } = Promise.withResolvers<undefined>();
  const gated: ChromiumEngine = {
    start: async () => {
      await gate;
      return engine.start();
    },
    print: async (html, job) => {
      await waitFor(gate, job?.signal);
      return engine.print(html, job);
    },
    renderMermaid: async (source, limits, options) => {
      await waitFor(gate, options?.signal);
      return engine.renderMermaid(source, limits, options);
    },
    close: () => engine.close(),
    stuck: () => engine.stuck(),
    sandboxLayers: async () => {
      await gate;
      return engine.sandboxLayers();
    },
  };
  return {
    engine: gated,
    open: () => {
      resolve(undefined);
    },
  };
}
