// `install-browser`: installs the print browser once, when an operator asks for it. An npm install
// of Pagestone downloads no browser, and nothing else downloads at run time (decision 0002). The
// download is Playwright's own installer for the headless shell of the Playwright version
// Pagestone pins, started as a program with fixed arguments, never through npx, which could fetch
// another version from the registry. The browser is checked by starting it through the engine's
// launch path, with its sandbox, the way every print starts it.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createChromiumEngine, UNPRINTABLE } from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { COMMAND } from "./name.ts";
import { CliError, EXIT_CODES, type ExitCode } from "./problems.ts";

/** Playwright's name of the browser the engine starts. */
const BROWSER = "chromium-headless-shell";

/** How much of Playwright's output is kept for the message and the plan, in characters. */
const KEPT_BYTES = 64 * 1024;

/** Playwright's installer program and version, from the playwright-core package Pagestone pins. */
function installer(): { program: string; version: string } {
  const manifestPath = createRequire(import.meta.url).resolve("playwright-core/package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    version: string;
    bin: Record<string, string>;
  };
  const bin = manifest.bin["playwright-core"] ?? "cli.js";
  return { program: join(dirname(manifestPath), bin), version: manifest.version };
}

interface Run {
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
 * Playwright's text as it may reach the terminal: its lines carry addresses and paths from the
 * environment and a download server's answer, so control characters become "?" (UNPRINTABLE), and
 * the user and password of a mirror's address are left out.
 */
const printable = (text: string) =>
  text
    .split("\n")
    .map((line) =>
      line
        .replace(/\r$/, "")
        .replace(UNPRINTABLE, "?")
        .replace(/\/\/[^/@\s]*@/g, "//"),
    )
    .join("\n");

/**
 * Runs `playwright-core install <args> chromium-headless-shell`. Its output is kept for the
 * message; with `pass`, its standard output also goes on there line by line, without the lines of
 * a stack trace, so the progress and the size of each download show while it runs.
 */
function playwright(args: readonly string[], io: Io, pass?: NodeJS.WritableStream): Promise<Run> {
  const child = spawn(process.execPath, [installer().program, "install", ...args, BROWSER], {
    env: io.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  // decoded as a stream, so a character split across two chunks stays whole
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  let stdout = "";
  let stderr = "";
  let line = "";
  const show = (text: string) => {
    if (pass !== undefined && !STACK_FRAME.test(text)) pass.write(`${printable(text)}\n`);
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
  // a stop of pagestone stops the download too
  const stop = () => child.kill();
  process.once("SIGTERM", stop);
  return new Promise((done) => {
    child.on("error", (error: NodeJS.ErrnoException) => {
      done({ code: null, signal: null, stdout, stderr: `Error: ${error.code ?? error.message}` });
    });
    child.on("close", (code, signal) => {
      process.off("SIGTERM", stop);
      if (line !== "") show(line);
      done({ code, signal, stdout, stderr });
    });
  });
}

/** The failure of Playwright's installer: its own first error line as the hint, if it gave one. */
function installFailed(run: Run): CliError {
  // Playwright writes its errors to standard output, a cause to standard error
  const said = printable(`${run.stderr}\n${run.stdout}`)
    .split("\n")
    .find((line) => line.startsWith("Error:"))
    ?.slice(0, 500);
  const network =
    "Check the network connection and any proxy (HTTPS_PROXY), or install where the download is allowed and copy the folder.";
  const hint =
    run.signal !== null
      ? `Playwright's installer was stopped by ${run.signal}. Run the command again.`
      : said === undefined
        ? network
        : `Playwright said: ${said} ${network}`;
  return new CliError(EXIT_CODES.engine, {
    code: "browser-install",
    message: "The print browser could not be installed.",
    hint,
  });
}

/** Starts the browser once through the engine, as a print would, and closes it. */
async function startBrowser(): Promise<void> {
  // the default start limit: the install check runs before any setting is read
  const engine = createChromiumEngine();
  try {
    await engine.start();
  } finally {
    await engine.close();
  }
}

/** The folders Playwright names as install locations in its plan. */
const locations = (plan: string) =>
  [...plan.matchAll(/^\s*Install location:\s*(.+)$/gm)].map(([, path]) => path?.trim() ?? "");

export interface BrowserFlags {
  /** Only list the files, from where and to where, and download nothing. */
  readonly dryRun: boolean;
  /** Download nothing: only start the installed browser. */
  readonly check: boolean;
}

/** Installs the print browser, or shows the plan, or checks the installed one. */
export async function installBrowser(flags: BrowserFlags, io: Io, name: string): Promise<ExitCode> {
  const checkHint = `Check it again at any time with "${COMMAND} install-browser --check".`;
  if (flags.check) {
    await startBrowser();
    io.stdout.write("The print browser starts, with its sandbox.\n");
    return EXIT_CODES.ok;
  }
  const { version } = installer();
  const plan = await playwright(["--dry-run"], io);
  if (plan.code !== 0) throw installFailed(plan);
  io.stdout.write(
    `${name} installs the print browser of Playwright ${version} once. Playwright downloads these files, unless they are installed already, and shows the size of each as it starts:\n\n${printable(plan.stdout.trimEnd())}\n\n`,
  );
  if (flags.dryRun) return EXIT_CODES.ok;
  // --no-remove: the folder may hold other programs' Playwright browsers, which stay
  const install = await playwright(["--no-remove"], io, io.stdout);
  if (install.code !== 0) throw installFailed(install);
  await startBrowser();
  const where = locations(printable(plan.stdout));
  io.stdout.write(
    `The print browser is installed${where.length === 0 ? "" : ` in ${where.join(" and ")}`}, and it starts with its sandbox. ${checkHint}\n`,
  );
  return EXIT_CODES.ok;
}
