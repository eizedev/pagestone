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
import { createChromiumEngine } from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { CliError, EXIT_CODES, type ExitCode } from "./problems.ts";
import { UNPRINTABLE } from "./text.ts";

/** Playwright's name of the browser the engine starts. */
const BROWSER = "chromium-headless-shell";

/** How much of Playwright's output is kept for the message and the plan: its start. */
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
  /** The start of standard output. */
  stdout: string;
  /** The start of standard error. */
  stderr: string;
}

/** A line of a stack trace, which Playwright writes with its errors. */
const STACK_FRAME = /^\s+at /;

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
  let stdout = "";
  let stderr = "";
  let line = "";
  const show = (text: string) => {
    if (pass !== undefined && !STACK_FRAME.test(text)) pass.write(`${text}\n`);
  };
  child.stdout.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    if (stdout.length < KEPT_BYTES) stdout += text;
    const lines = (line + text).split("\n");
    line = lines.pop() ?? "";
    lines.forEach(show);
  });
  child.stderr.on("data", (chunk: Buffer) => {
    if (stderr.length < KEPT_BYTES) stderr += chunk.toString("utf8");
  });
  return new Promise((done, fail) => {
    child.on("error", fail);
    child.on("close", (code) => {
      if (line !== "") show(line);
      done({ code, stdout, stderr });
    });
  });
}

/** The failure of Playwright's installer: its own first error line as the hint, if it gave one. */
function installFailed(run: Run): CliError {
  // Playwright writes its errors to standard output, a cause to standard error
  const said = `${run.stderr}\n${run.stdout}`
    .split("\n")
    .find((line) => line.startsWith("Error:"))
    ?.replace(UNPRINTABLE, "?")
    .slice(0, 500);
  const network =
    "Check the network connection and any proxy (HTTPS_PROXY), or install where the download is allowed and copy the folder.";
  return new CliError(EXIT_CODES.engine, {
    code: "browser-install",
    message: "The print browser could not be installed.",
    hint: said === undefined ? network : `Playwright said: ${said} ${network}`,
  });
}

/** Starts the browser once through the engine, as a print would, and closes it. */
async function startBrowser(): Promise<void> {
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
  /** Only show what would be downloaded, from where and to where. */
  readonly dryRun: boolean;
  /** Download nothing: only start the installed browser. */
  readonly check: boolean;
}

/** Installs the print browser, or shows the plan, or checks the installed one. */
export async function installBrowser(flags: BrowserFlags, io: Io, name: string): Promise<ExitCode> {
  const checkHint = `Check it again at any time with "${name} install-browser --check".`;
  if (flags.check) {
    await startBrowser();
    io.stdout.write("The print browser starts, with its sandbox.\n");
    return EXIT_CODES.ok;
  }
  const { version } = installer();
  const plan = await playwright(["--dry-run"], io);
  if (plan.code !== 0) throw installFailed(plan);
  io.stdout.write(
    `${name} installs the print browser of Playwright ${version} once. Playwright downloads these files and shows the size of each as it starts:\n\n${plan.stdout.trimEnd()}\n\n`,
  );
  if (flags.dryRun) return EXIT_CODES.ok;
  // --no-remove: the folder may hold other programs' Playwright browsers, which stay
  const install = await playwright(["--no-remove"], io, io.stdout);
  if (install.code !== 0) throw installFailed(install);
  await startBrowser();
  const where = locations(plan.stdout);
  io.stdout.write(
    `The print browser is installed${where.length === 0 ? "" : ` in ${where.join(" and ")}`}, and it starts with its sandbox. ${checkHint}\n`,
  );
  return EXIT_CODES.ok;
}
