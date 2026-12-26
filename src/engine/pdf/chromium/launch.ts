// How Pagestone starts Chromium, and the check that refuses a browser that runs without its sandbox,
// with fewer layers of it than browser.sandbox allows (sandbox-level.ts), or with one of its own
// background services on. Pagestone stays offline (decision 0002), so
// Chromium may not contact anyone on its own either: docs/network-requests.md lists these switches.
// first: it chooses the folder of the browser before Playwright reads it
import { missingMessage, printBrowser } from "./browsers-folder.ts";
import { chromium, type Browser, type BrowserContext, type LaunchOptions } from "playwright-core";
import { PdfEngineError } from "../pdf-engine.ts";
import { removeFolder, removeLeftFolders } from "../../util/process-folders.ts";
import { browserEnvironment } from "./browser-environment.ts";
import { createBrowserFolder } from "./browser-folders.ts";
import { sandboxRefusal, type SandboxLevel } from "./sandbox-level.ts";
import { sandboxLayers, type SandboxLayers } from "./sandbox-layers.ts";
import { BROWSER_START_TIMEOUT_MS } from "./start-limit.ts";

/**
 * The switches that turn off Chromium's own background services. Playwright passes most of them
 * too; they are stated here so that a Playwright update cannot drop one unseen, and the check below
 * reads them back from the running browser. Measured with full Chromium without these switches: it
 * contacts update.googleapis.com, clients2.google.com and www.google.com within seconds.
 * @internal exported for its tests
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
 * Switches that close a way out the page itself could take. A page that runs script, as the page
 * that draws diagrams does, could otherwise send UDP with WebRTC: neither the content security
 * policy nor the request block sees it. Measured: without this switch, a STUN server given to
 * RTCPeerConnection receives packets. Checked with its value, since another value opens it again.
 * @internal exported for its tests
 */
export const WAYS_OUT_CLOSED = [
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
] as const;

/**
 * Switches that switch off the sandbox, in part or whole. The engine refuses a browser with one.
 * Without any of them, Chromium on Linux refuses to start when it cannot sandbox itself. Compared
 * with Chromium 161's own lists, sandbox/policy/switches.cc and content_switches.cc; those only for
 * Windows, Android or ChromeOS are left out.
 */
const SANDBOX_OFF = [
  "--no-sandbox",
  "--single-process",
  "--no-zygote",
  "--disable-setuid-sandbox",
  "--disable-namespace-sandbox",
  "--disable-seccomp-filter-sandbox",
  "--disable-gpu-sandbox",
  // the GPU's work inside the browser process, which has no sandbox
  "--in-process-gpu",
  // each renderer started by another program, on Linux outside the sandboxed process it forks from
  "--renderer-cmd-prefix",
  // Chromium gives it to one helper process of its own; the browser itself never needs it
  "--no-zygote-sandbox",
  "--disable-webnn-compiler-sandbox",
] as const;

/**
 * How the engine starts Chromium: Playwright's headless shell, with its sandbox on. Playwright's
 * signal handlers stay on: without them, a SIGTERM would end Node.js without closing Chromium, and
 * its process and profile would stay behind. A service that drains jobs on shutdown (#33) decides
 * this again.
 */
function launchOptions(timeoutMs: number): LaunchOptions {
  return {
    // Playwright's own default of 180 s would keep a start waiting past the engine's limit
    timeout: timeoutMs,
    // Playwright turns the sandbox off unless this is true
    chromiumSandbox: true,
    args: [
      ...BACKGROUND_SERVICES_OFF,
      ...WAYS_OUT_CLOSED,
      // shared memory in the browser's temporary folder (browser-folders.ts), inside the system's,
      // rather than /dev/shm, which a container limits to
      // 64 MiB unless the operator sets a size, and Chromium fails when it runs out; the image's
      // /tmp is a memory file system with a size of its own (docs/getting-started/container.md).
      // Playwright passes it too; stated here so that a Playwright update cannot drop it unseen
      "--disable-dev-shm-usage",
      // lets the check below read the browser's command line over CDP
      "--enable-automation",
      // text at the widths of its font, as on macOS and as fonts/metrics.ts measures it: with
      // hinting, Chromium on Linux rounds the glyphs of bold text to whole pixels, so it is wider
      // than the widths that size table columns and charts (#447)
      "--font-render-hinting=none",
    ],
  };
}

/**
 * Starts Chromium with its profile in `profile`; the engine's tests pass one that watches it.
 * @internal
 */
export type Launch = (profile: string, options: LaunchOptions) => Promise<BrowserContext>;

/** The folder of each browser startChromium started, for closeChromium. */
const folders = new WeakMap<Browser, string>();

/** The layers of the sandbox of each browser startChromium started, read at its start. */
const layers = new WeakMap<Browser, SandboxLayers>();

/** The layers of the sandbox `browser` was started with, or unknown for one startChromium did not start. */
export const layersOf = (browser: Browser): SandboxLayers => layers.get(browser) ?? "unknown";

/**
 * Starts Chromium and checks it, its sandbox against `level`. Playwright never downloads a missing
 * browser at run time: it fails, and so does this, with `browser-missing` when the build is not
 * installed. The browser gets a folder of its own (browser-folders.ts), removed when the browser
 * closes or crashes, and once more by closeChromium.
 */
export async function startChromium(
  launch: Launch = (profile, options) => chromium.launchPersistentContext(profile, options),
  timeoutMs = BROWSER_START_TIMEOUT_MS,
  level: SandboxLevel = "full",
): Promise<Browser> {
  await removeLeftFolders("print-browser");
  const folder = await createBrowserFolder();
  let context: BrowserContext;
  try {
    // fresh options per launch, so that no launcher changes the next one
    context = await launch(folder.profile, {
      ...launchOptions(timeoutMs),
      artifactsDir: folder.artifacts,
      env: browserEnvironment(process.env, folder.temp),
    });
  } catch (error) {
    await removeFolder(folder.path);
    throw launchError(error);
  }
  context.on("close", () => void removeFolder(folder.path));
  try {
    // jobs open contexts of their own; the profile's context keeps no page, so no renderer
    await Promise.all(context.pages().map((page) => page.close()));
    const browser = context.browser();
    if (browser === null) throw new Error("Playwright started no browser.");
    await checkBrowser(browser);
    layers.set(browser, await checkLayers(browser, level));
    folders.set(browser, folder.path);
    return browser;
  } catch (error) {
    await context.close().catch(() => undefined);
    await removeFolder(folder.path);
    throw error;
  }
}

/**
 * Closes a browser startChromium started and removes its folder. The removal on the close event can
 * run while Chromium's processes still write into their profile as they end, and leave it behind;
 * once close() resolved, the browser has ended, so this removal leaves nothing.
 */
export async function closeChromium(browser: Browser): Promise<void> {
  await browser.close();
  const folder = folders.get(browser);
  if (folder !== undefined) await removeFolder(folder);
}

/**
 * A browser that did not start for want of its sandbox. Chromium on Linux logs "No usable
 * sandbox!" when it can neither create the user namespace its sandbox needs (the kernel has none,
 * or a container's seccomp profile or AppArmor keeps it out) nor find its setuid helper.
 * Playwright replaces such a log, and two other sandbox failures, with its own "Chromium
 * sandboxing failed!"; Chromium's words are matched too, for a launcher that passes the log on as
 * it is. The other three are the setuid helper's, measured in a container on a kernel without
 * user namespaces: under no-new-privileges, without the capability SYS_ADMIN, and without
 * SYS_CHROOT (getting-started/host.md#a-host-without-user-namespaces).
 */
const NO_SANDBOX =
  /Chromium sandboxing failed!|No usable sandbox!|The setuid sandbox is not running as root|Failed to move to new namespace|Cannot chroot into \/proc\/ directory/;

/**
 * The library the dynamic loader of Linux did not find when it started Chromium, in the browser's
 * log that Playwright passes on: "error while loading shared libraries: libnspr4.so: cannot open
 * shared object file". The loader names only the first one it misses.
 */
const MISSING_LIBRARY =
  /error while loading shared libraries: ([\w.+-]+): cannot open shared object file/;

/** The page that lists the system libraries the browser needs on Linux. */
const LIBRARIES_PAGE = "reference/cli/#libraries-on-linux";

/**
 * The error of an installed browser that did not start, with the library it misses and the page
 * of the list where its log names one.
 */
function launchFailure(error: unknown): PdfEngineError {
  const library = error instanceof Error ? MISSING_LIBRARY.exec(error.message)?.[1] : undefined;
  if (library === undefined) {
    return new PdfEngineError("browser-launch", "Chromium is installed, but did not start.", {
      cause: error,
    });
  }
  return new PdfEngineError(
    "browser-launch",
    `Chromium is installed, but did not start: the system library ${library} is missing, and perhaps others. Install the system libraries the print browser needs on Linux.`,
    { cause: error, docsPage: LIBRARIES_PAGE },
  );
}

/**
 * The error of a browser that did not start. A browser that is not installed, and a missing
 * sandbox, get their own codes: installing the browser helps only the first, and only the host
 * can help the second.
 */
function launchError(error: unknown): PdfEngineError {
  const browser = printBrowser();
  if (browser.state !== "installed") {
    return new PdfEngineError("browser-missing", missingMessage(browser), { cause: error });
  }
  if (error instanceof Error && NO_SANDBOX.test(error.message)) {
    return new PdfEngineError(
      "browser-sandbox",
      "Chromium could not set up its sandbox. It needs user namespaces, which the kernel, a container's seccomp profile and AppArmor must allow, or, on a kernel without them, its setuid helper with the rights the container page names.",
      { cause: error },
    );
  }
  return launchFailure(error);
}

/**
 * The command line the browser runs with, read over CDP.
 * @internal exported for its tests
 */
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
 * The layers of `browser`'s sandbox, read from a renderer of its own, or a `browser-sandbox` error when
 * `level` does not allow them.
 */
async function checkLayers(browser: Browser, level: SandboxLevel): Promise<SandboxLayers> {
  const read = await sandboxLayers(browser);
  const refusal = sandboxRefusal(read, level);
  if (refusal !== undefined) throw new PdfEngineError("browser-sandbox", refusal);
  return read;
}

/**
 * Refuses a browser that runs without its sandbox or with a background service on. It reads what
 * the running browser got, not what was asked for, so a launcher that drops a switch fails here.
 */
async function checkBrowser(browser: Browser): Promise<void> {
  const given = await commandLine(browser);
  // a switch counts by its name, also when it carries a value (`--no-sandbox=1`)
  const args = new Set(given.map((arg) => arg.split("=", 1)[0]));
  const unsafe = SANDBOX_OFF.filter((arg) => args.has(arg));
  if (unsafe.length > 0) {
    throw new PdfEngineError(
      "browser-unsafe",
      `Chromium runs without its sandbox (${unsafe.join(", ")}).`,
    );
  }
  const missing = BACKGROUND_SERVICES_OFF.filter((arg) => !args.has(arg));
  if (missing.length > 0) {
    throw new PdfEngineError(
      "browser-unsafe",
      `Chromium runs with background services on: ${missing.join(", ")} is missing.`,
    );
  }
  // the last value of a switch is the one Chromium uses
  const open = WAYS_OUT_CLOSED.filter((arg) => {
    const name = arg.slice(0, arg.indexOf("=") + 1);
    return given.findLast((g) => g.startsWith(name)) !== arg;
  });
  if (open.length > 0) {
    throw new PdfEngineError(
      "browser-unsafe",
      `Chromium runs with a way out open: ${open.join(", ")} is missing.`,
    );
  }
}
