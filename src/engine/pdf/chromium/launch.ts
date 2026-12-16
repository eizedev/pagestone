// How Pagestone starts Chromium, and the check that refuses a browser that runs without its sandbox
// or with one of its own background services on. Pagestone stays offline (decision 0002), so
// Chromium may not contact anyone on its own either: docs/network-requests.md lists these switches.
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import { PdfEngineError } from "../pdf-engine.ts";

/**
 * The switches that turn off Chromium's own background services. Playwright passes most of them
 * too; they are stated here so that a Playwright update cannot drop one unseen, and the check below
 * reads them back from the running browser. Measured with full Chromium without these switches: it
 * contacts update.googleapis.com, clients2.google.com and www.google.com within seconds.
 */
export const BACKGROUND_SERVICES_OFF = [
  // update and version checks, field trials and other requests Chromium starts by itself
  "--disable-background-networking",
  // component updates, such as the safe-browsing lists
  "--disable-component-update",
  "--safebrowsing-disable-auto-update",
  "--disable-client-side-phishing-detection",
  // reports about network errors and crashes, and usage statistics
  "--disable-domain-reliability",
  "--disable-breakpad",
  "--metrics-recording-only",
  // sync, default apps and extensions, which load or fetch on their own
  "--disable-sync",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-component-extensions-with-background-pages",
  // pings of the hyperlink auditing attribute `ping`, and first-run and default-browser checks
  "--no-pings",
  "--no-first-run",
  "--no-default-browser-check",
] as const;

/**
 * Switches that switch off the sandbox, in part or whole. The engine refuses a browser with one.
 * Without any of them, Chromium on Linux refuses to start when it cannot sandbox itself.
 */
const SANDBOX_OFF = [
  "--no-sandbox",
  "--single-process",
  "--no-zygote",
  "--disable-setuid-sandbox",
  "--disable-namespace-sandbox",
  "--disable-seccomp-filter-sandbox",
  "--disable-gpu-sandbox",
] as const;

/**
 * How the engine starts Chromium: Playwright's headless shell, with its sandbox on. Playwright's
 * signal handlers stay on: without them, a SIGTERM would end Node.js without closing Chromium, and
 * its process and profile would stay behind. A service that drains jobs on shutdown (#33) decides
 * this again.
 */
function launchOptions(): LaunchOptions {
  return {
    // Playwright turns the sandbox off unless this is true
    chromiumSandbox: true,
    // --enable-automation lets the check below read the browser's command line over CDP
    args: [...BACKGROUND_SERVICES_OFF, "--enable-automation"],
  };
}

/**
 * Starts Chromium and checks it. Playwright never downloads a missing browser at run time: it
 * fails, and so does this, with the command that installs it.
 */
export async function startChromium(
  launch: (options: LaunchOptions) => Promise<Browser> = (options) => chromium.launch(options),
): Promise<Browser> {
  let browser: Browser;
  try {
    // fresh options per launch, so that no launcher changes the next one
    browser = await launch(launchOptions());
  } catch (error) {
    throw new PdfEngineError(
      "launch",
      "Chromium did not start. If it is missing, install it with `npx playwright-core install chromium-headless-shell`; if its sandbox failed, the host must allow it, as the docs page Printing describes.",
      { cause: error },
    );
  }
  try {
    await checkBrowser(browser);
  } catch (error) {
    await browser.close().catch(() => undefined);
    throw error;
  }
  return browser;
}

/** The command line the browser runs with, read over CDP. */
export async function commandLine(browser: Browser): Promise<string[]> {
  const session = await browser.newBrowserCDPSession();
  try {
    const { arguments: args } = await session.send("Browser.getBrowserCommandLine");
    return args;
  } finally {
    await session.detach();
  }
}

/**
 * Refuses a browser that runs without its sandbox or with a background service on. It reads what
 * the running browser got, not what was asked for, so a launcher that drops a switch fails here.
 */
async function checkBrowser(browser: Browser): Promise<void> {
  // a switch counts by its name, also when it carries a value (`--no-sandbox=1`)
  const args = new Set((await commandLine(browser)).map((arg) => arg.split("=", 1)[0]));
  const unsafe = SANDBOX_OFF.filter((arg) => args.has(arg));
  if (unsafe.length > 0) {
    throw new PdfEngineError("unsafe", `Chromium runs without its sandbox (${unsafe.join(", ")}).`);
  }
  const missing = BACKGROUND_SERVICES_OFF.filter((arg) => !args.has(arg));
  if (missing.length > 0) {
    throw new PdfEngineError(
      "unsafe",
      `Chromium runs with background services on: ${missing.join(", ")} is missing.`,
    );
  }
}
