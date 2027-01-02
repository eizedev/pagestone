// Runs the command line as people run it: its program in a fresh Node.js process, with arguments,
// standard input, the environment and a working folder. The tests check exit codes and streams.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const BIN = fileURLToPath(new URL("../../src/cli/bin.ts", import.meta.url));

export interface Result {
  code: number | null;
  stdout: Buffer;
  stderr: string;
}

export interface RunOptions {
  cwd?: string;
  stdin?: string | Buffer;
  env?: Record<string, string>;
  /** The program to run, such as a symlink to the program. Default: the program itself. */
  program?: string;
}

/** Runs `pagestone <args>` and collects what it writes. */
export function pagestone(args: string[], options: RunOptions = {}): Promise<Result> {
  // the environment of the test without a display name, branding or settings, so a developer's
  // setting changes nothing
  const own = ([variable]: [string, unknown]) =>
    variable !== "PAGESTONE_CLI_NAME" &&
    variable !== "PAGESTONE_CONFIG" &&
    !variable.startsWith("PAGESTONE_BRANDING_") &&
    !variable.startsWith("PAGESTONE_LIMITS_") &&
    !variable.startsWith("PAGESTONE_BROWSER_") &&
    !variable.startsWith("PAGESTONE_TEMPLATES_") &&
    !variable.startsWith("PAGESTONE_REPORTS_") &&
    !variable.startsWith("PAGESTONE_AUTH_");
  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(Object.entries(process.env).filter(own)),
    ...options.env,
  };
  const child = spawn(process.execPath, [options.program ?? BIN, ...args], {
    cwd: options.cwd ?? process.cwd(),
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
  child.stdin.end(options.stdin ?? "");
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        code,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
  });
}

/** A fresh folder for one test, removed by the returned function. */
export function scratch(): { dir: string; remove: () => void } {
  // its real path, as the program names it: on macOS, the temporary folder is a link
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pagestone-cli-")));
  return {
    dir,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Runs `work` in a fresh folder, removed afterwards. */
export async function inFolder(work: (dir: string) => Promise<void>): Promise<void> {
  const { dir, remove } = scratch();
  try {
    await work(dir);
  } finally {
    remove();
  }
}

/** A valid request with one table that shows the data set `services`, given without content. */
// every host variable Playwright reads points at a closed port, and no proxy is inherited
export const CLOSED = {
  PLAYWRIGHT_DOWNLOAD_HOST: "http://127.0.0.1:9",
  PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: "http://127.0.0.1:9",
  HTTPS_PROXY: "",
  HTTP_PROXY: "",
  https_proxy: "",
  http_proxy: "",
};

export const REQUEST = {
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    title: "Services",
    sections: [
      {
        blocks: [
          { type: "heading", text: "Uptime" },
          { type: "table", data: "services" },
        ],
      },
    ],
  },
  data: [{ name: "services", format: "csv" }],
};

export const SERVICES_CSV = "service,uptime\nMail,99.95\nWeb,99.99\n";

/** The one JSON object an error with --json writes to standard error. */
export function problem(stderr: string): {
  code: string;
  message?: string;
  path?: string;
  hint?: string;
  errors?: { path: string }[];
} {
  const lines = stderr.trim().split("\n");
  assert.equal(lines.length, 1, stderr);
  return JSON.parse(lines[0] ?? "") as { code: string };
}

/**
 * Whether `text` names Pagestone apart from what stays on every installation (decision 0002): the
 * command to type, `pagestone` followed by one of its commands or `--help`, the names of the
 * PAGESTONE_ variables, and the print browser's own folder, named after the command (decision
 * 0007). A leaked site address such as pagestone.dev still counts.
 */
export const namesPagestone = (text: string) =>
  /pagestone/i.test(
    text
      .replace(
        /\bpagestone(?= (?:example|template|render|validate|install-browser|--help|<command>)(?![\w-]))/g,
        "",
      )
      .replace(/[/\\]pagestone[/\\]browsers\b/g, "")
      .replace(/\bPAGESTONE_[A-Z_]+\b/g, ""),
  );
