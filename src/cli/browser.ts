// The print browser on the command line (decision 0007). `install-browser` installs it when an
// operator asks for it, or shows its plan or its state. A render that finds it missing or outdated
// installs it only with consent: a yes in the terminal, or the setting browser.autoInstall
// (`--auto-install` for one command). Without either, it downloads nothing and says how to install
// it. The install itself is the engine's (src/engine/pdf/chromium/install.ts); the browser is
// checked by starting it through the engine's launch path, with its sandbox checked against
// browser.sandbox, as every print does, and the layers of that sandbox are shown with the level
// (decision 0008).
import {
  BrowserInstallError,
  buildName,
  chromiumOptionsOf,
  createChromiumEngine,
  describeLayers,
  installPlan,
  installPrintBrowser,
  installWays,
  missingMessage,
  printBrowser,
  sandboxWarning,
  type PrintBrowser,
  type SandboxLevel,
  type Settings,
} from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { COMMAND } from "./name.ts";
import { CliError, EXIT_CODES, type ExitCode } from "./problems.ts";

/**
 * The size of the download, measured from the download server's answers for build 1260 (Chrome
 * Headless Shell 161, Playwright 1.66.1): about 108 MB on macOS arm64, 115 MB on macOS x64, 138 MB
 * on Linux and 146 MB on Windows, with FFmpeg 1 to 2 MB more. Measure again when the build
 * changes: a test fails until SIZE_MEASURED_FOR names the new one.
 */
const DOWNLOAD_SIZE = "about 110 to 150 MB";
/**
 * The build DOWNLOAD_SIZE was measured for.
 * @internal exported for its test
 */
export const SIZE_MEASURED_FOR = "1260";

/**
 * Starts the browser once through the engine, as a print would, and closes it. Returns the lines
 * that name the layers of its sandbox and the level, and warn when the level let it start without
 * the syscall filter.
 */
async function startBrowser(settings: Settings): Promise<string> {
  const engine = createChromiumEngine(chromiumOptionsOf(settings));
  try {
    await engine.start();
    const layers = await engine.sandboxLayers();
    const level = settings.browser.sandbox;
    const warning = sandboxWarning(layers, level);
    return [
      `Sandbox: ${layers} (${describeLayers(layers)})`,
      levelLine(level),
      ...(warning === undefined ? [] : [`Warning: ${warning}`]),
    ].join("\n");
  } finally {
    await engine.close();
  }
}

/** Writes the warning of a sandbox its level cannot vouch for to `stderr`, for render and mcp. */
export const warnTo =
  (stderr: NodeJS.WritableStream) =>
  (warning: string): void => {
    stderr.write(`Warning: ${warning}\n`);
  };

/** The line on the level of the sandbox, in --check, after an install and in --version. */
export const levelLine = (level: SandboxLevel): string =>
  `Sandbox level: ${level} (browser.sandbox)`;

/** A failed install as the command line reports it: exit code 4 with Playwright's reason. */
function installError(error: unknown): unknown {
  if (!(error instanceof BrowserInstallError)) return error;
  return new CliError({
    code: error.code,
    message: error.message,
    hint: error.hint,
  });
}

/** The problem of a print browser that is not there, with every way to install it. */
function missingError(browser: PrintBrowser): CliError {
  const ways = installWays(
    `give --auto-install, or set browser.autoInstall (PAGESTONE_BROWSER_AUTO_INSTALL=true), and a render installs it without asking`,
  );
  return new CliError({
    code: "browser-missing",
    message: missingMessage(browser),
    hint: [
      `It looks for it in ${browser.folder.path}. Install it in one of these ways:`,
      ...ways.map((way) => `- ${way}`),
    ].join("\n"),
  });
}

/** The word for each state of the print browser, in --version and --check. */
const STATE = { installed: "installed", missing: "not installed", outdated: "outdated" } as const;

/** The lines `--check` and `--version` show: the build, its folder and its state. */
function stateLines(browser: PrintBrowser): string[] {
  const { folder, state, older } = browser;
  const whose = folder.own ? "its own folder" : "set by PLAYWRIGHT_BROWSERS_PATH";
  const shown =
    STATE[state] + (state === "outdated" ? `: only older builds (${older.join(", ")})` : "");
  return [
    `Print browser: ${buildName(browser.build)}`,
    `Folder: ${folder.path} (${whose})`,
    `State: ${shown}`,
  ];
}

/** The line of `--version` on the print browser: its build, and whether it is there. */
export function versionLine(browser: PrintBrowser = printBrowser()): string {
  return `Print browser: ${buildName(browser.build)}, ${STATE[browser.state]}`;
}

export interface BrowserFlags {
  /** Only list the files, from where and to where, and download nothing. */
  readonly dryRun: boolean;
  /** Download nothing: show the state and start the installed browser. */
  readonly check: boolean;
}

/** The line in place of the sandbox lines after an install, when a setting is wrong. */
const NOT_CHECKED = "Sandbox: not checked, a setting is wrong (validate names it)";

/**
 * The sandbox lines of a browser started with the settings `settingsOf` reads, or NOT_CHECKED when a
 * setting is wrong: a wrong setting blocks no install.
 */
async function startInstalled(settingsOf: () => Promise<Settings>): Promise<string> {
  let settings: Settings;
  try {
    settings = await settingsOf();
  } catch (error) {
    if (error instanceof CliError) return NOT_CHECKED;
    throw error;
  }
  return startBrowser(settings);
}

/**
 * Installs the print browser, or shows the plan, or checks the installed one; it starts the browser
 * with the settings `settingsOf` reads, which only --check needs to be right.
 */
export async function installBrowser(
  flags: BrowserFlags,
  io: Io,
  { name, settingsOf }: { name: string; settingsOf: () => Promise<Settings> },
): Promise<ExitCode> {
  const checkHint = `Check it again at any time with "${COMMAND} install-browser --check".`;
  if (flags.check) {
    const browser = printBrowser();
    io.stdout.write(`${stateLines(browser).join("\n")}\n`);
    if (browser.state !== "installed") throw missingError(browser);
    const sandbox = await startBrowser(await settingsOf());
    io.stdout.write(`The print browser starts, with its sandbox.\n${sandbox}\n`);
    return EXIT_CODES.ok;
  }
  try {
    const build = buildName(printBrowser().build);
    const plan = await installPlan(io.env);
    io.stdout.write(
      `${name} installs the print browser ${build} once. Playwright downloads these files, unless they are installed already, and shows the size of each as it starts:\n\n${plan.text}\n\n`,
    );
    if (flags.dryRun) return EXIT_CODES.ok;
    const removed = await installPrintBrowser(io.env, io.stdout);
    const sandbox = await startInstalled(settingsOf);
    const where = plan.locations;
    const gone = removed.length === 0 ? "" : ` It removed older builds: ${removed.join(", ")}.`;
    io.stdout.write(
      `The print browser is installed${where.length === 0 ? "" : ` in ${where.join(" and ")}`}, and it starts with its sandbox.${gone} ${checkHint}\n${sandbox}\n`,
    );
    return EXIT_CODES.ok;
  } catch (error) {
    throw installError(error);
  }
}

/** The steps of ensureBrowser, which a test replaces. */
export interface BrowserSteps {
  readonly printBrowser: () => PrintBrowser;
  readonly installPlan: typeof installPlan;
  readonly installPrintBrowser: typeof installPrintBrowser;
}

const STEPS: BrowserSteps = { printBrowser, installPlan, installPrintBrowser };

/**
 * Whether a render may ask before it installs: in a terminal, unless the request came from standard
 * input, which has used it up. A CI runner with a terminal has nobody to answer.
 */
export function canAsk(io: Io, request: string): boolean {
  const terminal = io.stdin.isTTY === true && io.stderr.isTTY === true;
  return request !== "-" && terminal && (io.env.CI ?? "") === "";
}

export interface EnsureOptions {
  /** The display name. */
  readonly name: string;
  /** browser.autoInstall, or --auto-install. */
  readonly autoInstall: boolean;
  /** Whether a question may be asked: standard input is free, and it and standard error are terminals. */
  readonly canAsk: boolean;
}

/**
 * Whether the answer to a yes-or-no question is yes: Enter alone, `y` or `yes`. Standard input that
 * ends before a line, such as Ctrl-D, is no.
 */
async function answeredYes(io: Io): Promise<boolean> {
  let text = "";
  for await (const chunk of io.stdin) {
    text += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    if (text.includes("\n")) break;
  }
  // the answer's own line ends the question's; without one, the next message needs a line of its own
  if (!text.includes("\n")) {
    io.stderr.write("\n");
    return false;
  }
  return ["", "y", "yes"].includes((text.split("\n", 1)[0] ?? "").trim().toLowerCase());
}

/**
 * Makes sure the print browser is installed before a render prints: nothing to do when it is;
 * with browser.autoInstall it installs it with one line on standard error; in a terminal it asks
 * once, naming the size and the source; else it fails with `browser-missing` and the ways to
 * install it. Standard output stays the PDF's, so everything goes to standard error.
 */
export async function ensureBrowser(
  io: Io,
  options: EnsureOptions,
  steps: BrowserSteps = STEPS,
): Promise<void> {
  const browser = steps.printBrowser();
  if (browser.state === "installed") return;
  const build = buildName(browser.build);
  try {
    if (options.autoInstall) {
      io.stderr.write(
        `${options.name}: installing the print browser ${build} into ${browser.folder.path}, without asking (browser.autoInstall or --auto-install).\n`,
      );
      await steps.installPrintBrowser(io.env);
      return;
    }
    if (!options.canAsk) throw missingError(browser);
    const { host } = await steps.installPlan(io.env);
    io.stderr.write(
      `${options.name}: ${missingMessage(browser)}\nInstall it now? It downloads ${DOWNLOAD_SIZE} from ${host ?? "Playwright's download server"} into ${browser.folder.path}. [Y/n] `,
    );
    if (!(await answeredYes(io))) throw missingError(browser);
    await steps.installPrintBrowser(io.env, io.stderr);
    io.stderr.write(`${options.name}: the print browser is installed.\n`);
  } catch (error) {
    throw installError(error);
  }
}

/** The line that says the next print downloads the browser, where it is missing. */
export const browserNote = (): string[] =>
  printBrowser().state === "installed"
    ? []
    : ["The print browser is missing: the first render downloads it, or says how to install it."];
