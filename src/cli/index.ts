// The command line `pagestone`: `render` prints a render request to a PDF, `validate` checks one,
// and `install-browser` installs the print browser once.
// It uses the engine and imports nothing from server or mcp (eslint.config.js checks it). bin.ts
// runs it; this module does nothing on import, so tests and the package check can load it.
import { readFileSync } from "node:fs";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { helpText } from "./help.ts";
import { displayName } from "./name.ts";
import { EXIT_CODES, problemOf, usageError, type ExitCode, type Problem } from "./problems.ts";
import { installBrowser } from "./browser.ts";
import { render, validate, type Io } from "./commands.ts";
import { UNPRINTABLE } from "./text.ts";

export type { Io } from "./commands.ts";

const COMMON = {
  help: { type: "boolean", short: "h" },
  json: { type: "boolean" },
} as const satisfies ParseArgsConfig["options"];

const OPTIONS = {
  render: {
    ...COMMON,
    output: { type: "string", short: "o" },
    root: { type: "string" },
    data: { type: "string", multiple: true },
  },
  validate: COMMON,
  "install-browser": {
    ...COMMON,
    "dry-run": { type: "boolean" },
    check: { type: "boolean" },
  },
} as const satisfies Record<string, ParseArgsConfig["options"]>;

type Command = keyof typeof OPTIONS;

const isCommand = (word: string | undefined): word is Command =>
  word !== undefined && Object.hasOwn(OPTIONS, word);

/** The version of the package this file belongs to: package.json is two folders up in src/ and dist/. */
function version(): string {
  const manifest = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
  return (JSON.parse(manifest) as { version: string }).version;
}

/** A problem as the caller asked for it: one JSON line, or text with the display name. */
function report(problem: Problem, json: boolean, name: string): string {
  // JSON escapes C0 controls itself; C1 controls and formatting characters are escaped here too
  if (json) {
    const escaped = JSON.stringify(problem).replace(
      UNPRINTABLE,
      // every UTF-16 unit, so a character outside the BMP stays a valid pair
      (c) =>
        [...Array(c.length).keys()]
          .map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`)
          .join(""),
    );
    return `${escaped}\n`;
  }
  const lines = [`${name}: ${problem.message} (${problem.code})`];
  if (problem.path !== undefined) lines.push(`  at ${problem.path}`);
  for (const error of problem.errors ?? []) {
    const at = error.path === "" ? "the document" : error.path;
    lines.push(
      `  ${at}: ${error.message} (${error.code})${error.hint === "" ? "" : ` ${error.hint}`}`,
    );
  }
  if (problem.hint !== undefined) lines.push(problem.hint);
  return `${lines.map((line) => line.replace(UNPRINTABLE, "?")).join("\n")}\n`;
}

/** The arguments of a command, or a usage error that names the help. */
function parse(command: Command, args: string[], name: string) {
  try {
    return parseArgs({ args, options: OPTIONS[command], allowPositionals: true, strict: true });
  } catch (error) {
    // parseArgs names the option it refused; its message holds only what was typed
    const message = error instanceof Error ? error.message : String(error);
    throw usageError(message, `Run "${name} ${command} --help" for the options.`);
  }
}

/** Runs one command with the request it names. */
async function run(command: Command, args: string[], io: Io, name: string): Promise<ExitCode> {
  const { values, positionals } = parse(command, args, name);
  if (values.help === true) {
    io.stdout.write(helpText(command, name));
    return EXIT_CODES.ok;
  }
  const usage = `Run "${name} ${command} --help" for the usage.`;
  if (command === "install-browser") {
    if (positionals.length > 0) throw usageError("install-browser takes no file.", usage);
    const { check, "dry-run": dryRun } = values as { check?: boolean; "dry-run"?: boolean };
    if (check === true && dryRun === true) {
      throw usageError("Give --check or --dry-run, not both.", usage);
    }
    return installBrowser({ check: check === true, dryRun: dryRun === true }, io, name);
  }
  if (positionals.length > 1) throw usageError("Give one request.", usage);
  const request = positionals[0] ?? "-";
  switch (command) {
    case "validate":
      return validate(request, io);
    case "render": {
      const { output, root, data } = values as { output?: string; root?: string; data?: string[] };
      return render(request, { output, root, data }, io, name);
    }
  }
}

/**
 * Runs the command line with its arguments, without the program name, and returns the exit code.
 * Every failure is reported on standard error, as text or with --json as one JSON object; nothing
 * shows a stack trace.
 */
export async function runCli(args: string[], io: Io): Promise<ExitCode> {
  const name = displayName(io.env);
  const [first, ...rest] = args;
  try {
    if (first === "--version") {
      io.stdout.write(`${version()}\n`);
      return EXIT_CODES.ok;
    }
    if (first === "-h" || first === "--help") {
      io.stdout.write(helpText("overview", name));
      return EXIT_CODES.ok;
    }
    // without a command, the help goes where errors go, and the exit code says it is wrong usage
    if (first === undefined) {
      io.stderr.write(helpText("overview", name));
      return EXIT_CODES.usage;
    }
    if (!isCommand(first)) {
      throw usageError(`"${first}" is not a command.`, `Run "${name} --help" for the commands.`);
    }
    return await run(first, rest, io, name);
  } catch (error) {
    const { exit, problem } = problemOf(error);
    // read from the arguments themselves, also when parsing them failed; "--" ends the options
    const options = args.includes("--") ? args.slice(0, args.indexOf("--")) : args;
    io.stderr.write(report(problem, options.includes("--json"), name));
    return exit;
  }
}
