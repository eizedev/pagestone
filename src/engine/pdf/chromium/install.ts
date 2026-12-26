// The install of the print browser: Playwright's own installer for the headless shell of the
// Playwright version Pagestone pins, started as a program with fixed arguments, never through npx,
// which could fetch another version from the registry. It downloads only when an operator asked
// for it: with `install-browser`, after a yes in the terminal, or with the setting
// browser.autoInstall (decision 0007). In Pagestone's own folder, it then removes the builds no
// installed Pagestone uses any more; a folder the operator named may hold other tools' browsers,
// so there it removes nothing.
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { COMMAND } from "../../branding.ts";
import { UNPRINTABLE } from "../../util/printable.ts";
import { BROWSER, browsersFolder, printBrowser, type BrowsersFolder } from "./browsers-folder.ts";

/** How much of Playwright's output is kept for the message and the plan, in characters. */
const KEPT_BYTES = 64 * 1024;

/** Playwright's installer program, from the playwright-core package Pagestone pins. */
function installer(): string {
  const manifestPath = createRequire(import.meta.url).resolve("playwright-core/package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    bin: Record<string, string>;
  };
  const bin = manifest.bin["playwright-core"] ?? "cli.js";
  return join(dirname(manifestPath), bin);
}

/** A run of Playwright's installer. */
export interface InstallerRun {
  code: number | null;
  /** The signal that stopped it, if one did. */
  signal: NodeJS.Signals | null;
  /** The start of standard output. */
  stdout: string;
  /** The start of standard error. */
  stderr: string;
}

/** A line of a stack trace, which Playwright writes with its errors. */
const STACK_FRAME = /^\s+at /;

/**
 * Playwright's text as it may reach a terminal or a log: its lines carry addresses and paths from
 * the environment and a download server's answer, so control characters become "?", and the user
 * and password of a mirror's address are left out.
 */
const printable = (text: string) =>
  text
    .split("\n")
    .map((line) =>
      line
        .replace(/\r$/, "")
        .replace(UNPRINTABLE, "?")
        // up to the last "@" before the path: a password may hold one unescaped
        .replace(/\/\/[^/\s]*@/g, "//"),
    )
    .join("\n");

/**
 * Leaves the user and password of every address in the environment, such as a mirror's or a
 * proxy's, out of a text, as they are set and as an address writes them: `printable` finds them by
 * the form of an address, which a password with a "/" breaks.
 */
function withoutCredentials(env: NodeJS.ProcessEnv): (text: string) => string {
  const credentials = Object.values(env).flatMap((value = "") => {
    const given = /^\s*[a-z][\w+.-]*:\/\/(.+)@/is.exec(value)?.[1];
    if (given === undefined) return [];
    return [given, given.replace(/^[^:]*:/, ""), URL.parse(value)?.password ?? ""];
  });
  // one of three characters or fewer would also match the words of a message
  const known = credentials.filter(({ length }) => length > 3).sort((a, b) => b.length - a.length);
  return (text) => known.reduce((left, one) => left.replaceAll(one, ""), text);
}

/** The variables Playwright reads a mirror from, also as npm sets them from its own settings. */
const MIRROR = /^(?:npm_(?:package_)?config_)?playwright_(?:chromium_)?download_host$/i;

/**
 * Throws a BrowserInstallError when a mirror in `env` is no http or https address. Playwright's
 * messages would show it as it is, with a password `withoutCredentials` cannot tell from the rest.
 */
function checkMirrors(env: NodeJS.ProcessEnv): void {
  for (const [name, value = ""] of Object.entries(env)) {
    if (!MIRROR.test(name) || value.trim() === "" || /^\s*https?:\/\//i.test(value)) continue;
    // the name only: the value may hold the password
    throw new BrowserInstallError(
      `The mirror in ${name} is no address that starts with http:// or https://. Correct the variable, or unset it to download from Playwright's own servers.`,
    );
  }
}

/**
 * The installer's environment: the caller's, without Pagestone's own variables, which may hold
 * the operator's secrets and which the installer needs none of, and with Pagestone's folder.
 * @internal exported for its tests
 */
export function installerEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // every variable of Pagestone starts with its command's name, under any branding (0002)
  const own = `${COMMAND.toUpperCase()}_`;
  const given = Object.entries(env).filter(([name]) => !name.startsWith(own));
  return { ...Object.fromEntries(given), PLAYWRIGHT_BROWSERS_PATH: browsersFolder().path };
}

const STOPS = ["SIGTERM", "SIGINT"] as const;

/**
 * Lets a stop of Pagestone stop `child` too, also a SIGINT sent to Pagestone alone, until the
 * returned function is called, once the child has ended. A listener takes the signal's default
 * away, so that function then ends this process by the signal, unless a listener of its own, such
 * as the server's, saw to it: a stopped install must not go on to print.
 */
function stopWith(child: ChildProcess): () => void {
  let unhandled: NodeJS.Signals | undefined;
  const stop = (signal: NodeJS.Signals) => {
    if (process.listenerCount(signal) === 0) unhandled = signal;
    child.kill(signal);
  };
  // first in line: once() has taken it off when it runs, so only the listeners of others count
  for (const signal of STOPS) process.prependOnceListener(signal, stop);
  return () => {
    for (const signal of STOPS) process.off(signal, stop);
    if (unhandled !== undefined) process.kill(process.pid, unhandled);
  };
}

/**
 * Runs `playwright-core install <args> chromium-headless-shell` with `env` and the folder of this
 * process. Its output is kept for the message; with `pass`, its standard output also goes on there
 * line by line, without the lines of a stack trace, so the progress and the size of each download
 * show while it runs.
 */
async function runInstaller(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  pass?: NodeJS.WritableStream,
): Promise<InstallerRun> {
  checkMirrors(env);
  const child = spawn(process.execPath, [installer(), "install", ...args, BROWSER], {
    env: installerEnv(env),
    stdio: ["ignore", "pipe", "pipe"],
  });
  // decoded as a stream, so a character split across two chunks stays whole
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  let stdout = "";
  let stderr = "";
  let line = "";
  const clean = withoutCredentials(env);
  const show = (text: string) => {
    if (pass !== undefined && !STACK_FRAME.test(text)) pass.write(`${printable(clean(text))}\n`);
  };
  child.stdout.on("data", (text: string) => {
    if (stdout.length < KEPT_BYTES) stdout += text;
    const lines = (line + text).split("\n");
    // a line without an end is shown in parts rather than held without bound
    line = lines.pop() ?? "";
    if (line.length > KEPT_BYTES) {
      lines.push(line);
      line = "";
    }
    lines.forEach(show);
  });
  child.stderr.on("data", (text: string) => {
    if (stderr.length < KEPT_BYTES) stderr += text;
  });
  const settled = stopWith(child);
  return new Promise((done) => {
    child.on("error", (error: NodeJS.ErrnoException) => {
      settled();
      done({ code: null, signal: null, stdout, stderr: `Error: ${error.code ?? error.message}` });
    });
    child.on("close", (code, signal) => {
      settled();
      if (line !== "") show(line);
      done({ code, signal, stdout: clean(stdout), stderr: clean(stderr) });
    });
  });
}

/** An install of the print browser that failed, with the reason in its hint: Playwright's, or ours. */
export class BrowserInstallError extends Error {
  readonly code = "browser-install";
  readonly hint: string;

  constructor(run: InstallerRun | string) {
    super("The print browser could not be installed.");
    this.name = "BrowserInstallError";
    if (typeof run === "string") {
      this.hint = run;
      return;
    }
    // Playwright writes its errors to standard output, a cause to standard error
    const said = printable(`${run.stderr}\n${run.stdout}`)
      .split("\n")
      .find((line) => line.startsWith("Error:"))
      ?.slice(0, 500);
    const network =
      "Check the network connection and any proxy (HTTPS_PROXY), or install where the download is allowed and copy the folder.";
    this.hint =
      run.signal !== null
        ? `Playwright's installer was stopped by ${run.signal}. Run the command again.`
        : said === undefined
          ? network
          : `Playwright said: ${said.replace(/[.!]?$/, ".")} ${network}`;
  }
}

/** What the installer would download, from where and to where, as it lists it without a download. */
export interface InstallPlan {
  /** Playwright's list, printable. */
  readonly text: string;
  /** The folders it names as install locations. */
  readonly locations: readonly string[];
  /** The host of the print browser's first download address, such as `cdn.playwright.dev`. */
  readonly host: string | undefined;
}

/** The plan of an install, from Playwright's dry run, which makes no connection. */
export async function installPlan(env: NodeJS.ProcessEnv): Promise<InstallPlan> {
  const run = await runInstaller(["--dry-run"], env);
  if (run.code !== 0) throw new BrowserInstallError(run);
  const text = printable(run.stdout.trimEnd());
  const locations = [...text.matchAll(/^[ \t]*Install location:(.+)$/gm)].map(
    ([, path]) => path?.trim() ?? "",
  );
  const url = /^[ \t]*Download url:[ \t]*(\S+)/m.exec(text)?.[1];
  let host: string | undefined;
  try {
    host = url === undefined ? undefined : new URL(url).host;
  } catch {
    // an address Playwright lists that is no URL names no host
  }
  return { text, locations, host };
}

/**
 * Installs the print browser into the folder of this process. In Pagestone's own folder it then
 * lets Playwright remove the builds that no installed Pagestone uses: Playwright's installer does
 * that by itself when it is not told --no-remove, and downloads nothing for a browser that is
 * installed. It returns the build numbers it removed.
 */
export async function installPrintBrowser(
  env: NodeJS.ProcessEnv,
  pass?: NodeJS.WritableStream,
  folder: BrowsersFolder = browsersFolder(),
): Promise<readonly string[]> {
  // --no-remove on the download: what it would remove stays until the new build is complete
  const install = await runInstaller(["--no-remove"], env, pass);
  if (install.code !== 0) throw new BrowserInstallError(install);
  if (!folder.own) return [];
  const before = printBrowser(folder).older;
  // the browser is installed by now: a clean-up that fails leaves the old builds, and no error
  const cleanup = await runInstaller([], env);
  if (cleanup.code !== 0) return [];
  const after = new Set(printBrowser(folder).older);
  return before.filter((revision) => !after.has(revision));
}

/**
 * The ways to install a print browser that is missing, one line each, for a message or a log, with
 * the command to type: `autoInstall` says how the reader sets browser.autoInstall where they are.
 */
export function installWays(autoInstall: string): string[] {
  return [
    autoInstall,
    `run "${COMMAND} install-browser" once`,
    "use the container image, which brings its browser",
    // printing on a server of its own (#492) joins here once it exists
  ];
}
