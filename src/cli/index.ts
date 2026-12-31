// The command line `pagestone`: `example` writes the files of an example, `render` prints a render request to a PDF, `validate` checks one,
// `install-browser` installs the print browser once, `reports` lists the reports a request may name, `explain` prints what a code means, `token
// new` makes an API token for the REST server, and `mcp` serves the MCP tools over standard input
// and output. The operator's branding comes from the settings (docs/reference/branding.md): its
// name, links and support line.
// It uses the engine and mcp, and imports nothing from server (eslint.config.js checks it). bin.ts
// runs it; this module does nothing on import, so tests and the package check can load it.
import { parseArgs, type ParseArgsConfig } from "node:util";
import { helpText } from "./help.ts";
import { COMMAND, displayName } from "./name.ts";
import {
  CliError,
  EXIT_CODES,
  problemOf,
  usageError,
  type ExitCode,
  type Problem,
} from "./problems.ts";
import { exampleText, type ExampleOptions } from "./example.ts";
import { explainText } from "./explain.ts";
import { jsonLine, textLines } from "./output.ts";
import { ensureBrowser, installBrowser, levelLine, versionLine } from "./browser.ts";
import { render, validate, type Asked, type DataFlags, type Io } from "./commands.ts";
import { serveMcp } from "./mcp.ts";
import { showReports } from "./reports.ts";
import { tokenNew, type TokenOptions } from "./token.ts";
import { settingsFrom, settingsOf } from "./settings.ts";
import {
  DEFAULT_BRANDING,
  FAIL_ON,
  packageVersion,
  readSettings,
  renamed,
  settingsSkippingProblems,
  type Branding,
  type Code,
  type Settings,
  type FailOn,
  type RenderWarning,
} from "../engine/index.ts";

export type { Io } from "./commands.ts";

const COMMON = {
  help: { type: "boolean", short: "h" },
  json: { type: "boolean" },
} as const satisfies ParseArgsConfig["options"];

/** The options of a command that reads the operator's settings. */
const SETTINGS = { config: { type: "string" } } as const satisfies ParseArgsConfig["options"];

/** The option of a command that prints: browser.autoInstall for this command (decision 0007). */
const AUTO_INSTALL = {
  "auto-install": { type: "boolean" },
} as const satisfies ParseArgsConfig["options"];

/** The options of a command that reads the request's data sets and values from options and has its warnings. */
const DATA = {
  report: { type: "string" },
  root: { type: "string" },
  data: { type: "string", multiple: true },
  value: { type: "string", multiple: true },
  values: { type: "string", multiple: true },
  "fail-on": { type: "string" },
} as const satisfies ParseArgsConfig["options"];

const OPTIONS = {
  render: {
    ...COMMON,
    ...SETTINGS,
    ...DATA,
    ...AUTO_INSTALL,
    output: { type: "string", short: "o" },
  },
  validate: { ...COMMON, ...SETTINGS, ...DATA },
  mcp: { ...COMMON, ...SETTINGS, ...AUTO_INSTALL, output: { type: "string", short: "o" } },
  "install-browser": {
    ...COMMON,
    ...SETTINGS,
    "dry-run": { type: "boolean" },
    check: { type: "boolean" },
  },
  reports: { ...COMMON, ...SETTINGS },
  explain: COMMON,
  example: { ...COMMON, list: { type: "boolean" } },
  token: {
    ...COMMON,
    name: { type: "string" },
    owner: { type: "string" },
    scope: { type: "string", multiple: true },
    expires: { type: "string" },
  },
} as const satisfies Record<string, ParseArgsConfig["options"]>;

type Command = keyof typeof OPTIONS;

const isCommand = (word: string | undefined): word is Command =>
  word !== undefined && Object.hasOwn(OPTIONS, word);

/** A problem as the caller asked for it: one JSON line, or text with the display name. */
function report(problem: Problem, json: boolean, name: string): string {
  if (json) return jsonLine(problem);
  const lines = [`${name}: ${problem.message} (${problem.code})`];
  if (problem.path !== undefined) lines.push(`  at ${problem.path}`);
  for (const error of problem.errors ?? []) {
    const at = error.path === "" ? "the document" : error.path;
    lines.push(
      `  ${at}: ${error.message} (${error.code})${error.hint === "" ? "" : ` ${error.hint}`}`,
    );
  }
  for (const issue of problem.issues ?? []) lines.push(`  ${issue.path}: ${issue.code}`);
  for (const { source, message } of problem.settings ?? []) lines.push(`  ${source}: ${message}`);
  for (const { code, message, path } of problem.warnings ?? []) {
    lines.push(`  ${path ?? "the report"}: ${message} (${code})`);
  }
  if (problem.hint !== undefined) lines.push(...problem.hint.split("\n"));
  if (problem.docs !== undefined) lines.push(`See ${problem.docs}`);
  return textLines(lines);
}

/**
 * A report's warnings as the caller asked for them: one JSON line, or a line of text for each
 * with its place and its hint below.
 */
function warningsText(warnings: readonly RenderWarning[], json: boolean, name: string): string {
  if (json) return jsonLine({ warnings });
  return textLines(
    warnings.flatMap(({ code, message, path, hint, docs }) => [
      `${name}: warning: ${message} (${code})`,
      ...(path === undefined ? [] : [`  at ${path}`]),
      `  ${hint}`,
      ...(docs === undefined ? [] : [`  See ${docs}`]),
    ]),
  );
}

/** The level --fail-on names, or a usage error. */
function failOnFlag(given: string | undefined, usage: string): FailOn | undefined {
  if (given === undefined || (FAIL_ON as readonly string[]).includes(given)) {
    return given as FailOn | undefined;
  }
  throw usageError(`--fail-on takes ${FAIL_ON.join(" or ")}.`, usage);
}

/**
 * What parseArgs refused, in a sentence of our own for an unknown option: its own message goes on
 * about positional arguments after `--` and leaves a quote open. Its message holds only what was typed.
 */
function parseMessage(error: unknown, command: Command): string {
  const message = error instanceof Error ? error.message : String(error);
  const unknown = /^Unknown option '([^']*)'/.exec(message);
  if ((error as { code?: unknown }).code !== "ERR_PARSE_ARGS_UNKNOWN_OPTION" || unknown === null) {
    return message;
  }
  return `${command} has no option ${unknown[1] ?? ""}.`;
}

/** What to type for a problem of the request whose fix is an option of the command line. */
const OPTION_HINTS: Readonly<Partial<Record<Code, string>>> = {
  "data-content": "Give a data set's file with --data <name>=<file>, for a name the request has.",
};

/** The problem with the option that fixes it as its hint, where it has none of its own. */
function withOptionHint(problem: Problem): Problem {
  const hint = OPTION_HINTS[problem.code];
  return problem.hint !== undefined || hint === undefined ? problem : { ...problem, hint };
}

/** The arguments of a command, or a usage error that names the help. */
function parse(command: Command, args: string[]) {
  try {
    return parseArgs({ args, options: OPTIONS[command], allowPositionals: true, strict: true });
  } catch (error) {
    throw usageError(
      parseMessage(error, command),
      `Run "${COMMAND} ${command} --help" for the options.`,
    );
  }
}

/**
 * The line of --version on the sandbox level, from PAGESTONE_CONFIG and the variables. A wrong
 * setting does not stop --version: the line says so, and a command that prints names the problem.
 */
async function versionLevelLine(env: NodeJS.ProcessEnv): Promise<string> {
  try {
    return levelLine((await settingsOf(undefined, env)).browser.sandbox);
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return "Sandbox level: not read, a setting is wrong (validate names it)";
  }
}

/**
 * The display name and the branding a command shows. Until the command reads its settings, they
 * come from PAGESTONE_CONFIG and the variables, a wrong value at its default; then from its
 * settings.
 */
interface Shown {
  name: string;
  branding: Branding;
}

/** What `branding` shows: its name, unless PAGESTONE_CLI_NAME names the command line itself. */
function shownOf(env: NodeJS.ProcessEnv, branding: Branding): Shown {
  return { name: displayName(env, renamed(branding) ? branding.name : undefined), branding };
}

/**
 * The settings of a command, from --config `file` or PAGESTONE_CONFIG, whose branding `shown`
 * then shows.
 */
async function commandSettings(
  file: string | undefined,
  env: NodeJS.ProcessEnv,
  shown: Shown,
): Promise<Settings> {
  const layers = await readSettings(env, file);
  // the file's branding counts for the problems of its settings too, a wrong value at its default
  Object.assign(shown, shownOf(env, settingsSkippingProblems(layers).branding));
  return settingsFrom(layers);
}

/** Runs one command with the request it names. */
async function run(command: Command, args: string[], io: Io, shown: Shown): Promise<ExitCode> {
  const { name, branding } = shown;
  const { values, positionals } = parse(command, args);
  if (values.help === true) {
    io.stdout.write(helpText(command, name));
    return EXIT_CODES.ok;
  }
  const usage = `Run "${COMMAND} ${command} --help" for the usage.`;
  if (command === "install-browser") return runInstall({ values, positionals }, io, name);
  if (command === "token") {
    if (positionals.length !== 1 || positionals[0] !== "new") {
      throw usageError('The command is "token new".', usage);
    }
    return tokenNew(values as TokenOptions, io);
  }
  if (command === "explain") {
    if (positionals.length !== 1) throw usageError("Give one code.", usage);
    io.stdout.write(explainText(positionals[0] ?? "", values.json === true, branding));
    return EXIT_CODES.ok;
  }
  if (command === "example") {
    const options = values as ExampleOptions;
    io.stdout.write(await exampleText(positionals, options, branding.schemaBaseUrl));
    return EXIT_CODES.ok;
  }
  if (command === "reports") {
    if (positionals.length > 0) throw usageError("reports takes no name.", usage);
    const { config, json } = values as { config?: string; json?: boolean };
    showReports(await commandSettings(config, io.env, shown), json === true, io.stdout);
    return EXIT_CODES.ok;
  }
  if (command === "mcp") {
    if (positionals.length > 0) throw usageError("mcp takes no file.", usage);
    const given = values as { output?: string; config?: string; "auto-install"?: boolean };
    const settings = await commandSettings(given.config, io.env, shown);
    // over stdio nobody can be asked: without the setting, each render says what is missing
    if (settings.browser.autoInstall || given["auto-install"] === true) {
      await ensureBrowser(io, { name: shown.name, autoInstall: true, canAsk: false });
    }
    return serveMcp(given.output, io, settings);
  }
  return runRequest(command, { values, positionals }, io, shown);
}

/** Runs install-browser with its options. */
function runInstall(
  parsed: { values: object; positionals: string[] },
  io: Io,
  name: string,
): Promise<ExitCode> {
  const usage = `Run "${COMMAND} install-browser --help" for the usage.`;
  if (parsed.positionals.length > 0) throw usageError("install-browser takes no file.", usage);
  const given = parsed.values as { check?: boolean; "dry-run"?: boolean; config?: string };
  const { check, "dry-run": dryRun } = given;
  if (check === true && dryRun === true) {
    throw usageError("Give --check or --dry-run, not both.", usage);
  }
  // the start limit and the sandbox level the browser starts with, as a render's; read only
  // where the browser starts, so a wrong setting blocks no plan and no install
  const flags = { check: check === true, dryRun: dryRun === true };
  return installBrowser(flags, io, { name, settingsOf: () => settingsOf(given.config, io.env) });
}

/** The options of render and validate, as parsed. */
interface RequestValues {
  report?: string;
  root?: string;
  data?: string[];
  value?: string[];
  values?: string[];
  "fail-on"?: string;
  json?: boolean;
  config?: string;
  output?: string;
  "auto-install"?: boolean;
}

/** Runs render or validate with the request its arguments name, a report, or standard input. */
async function runRequest(
  command: "render" | "validate",
  parsed: { values: object; positionals: string[] },
  io: Io,
  shown: Shown,
): Promise<ExitCode> {
  const usage = `Run "${COMMAND} ${command} --help" for the usage.`;
  if (parsed.positionals.length > 1) throw usageError("Give one request.", usage);
  const given = parsed.values as RequestValues;
  const [file] = parsed.positionals;
  if (given.report !== undefined && file !== undefined) {
    throw usageError("Give a request or --report, not both.", usage);
  }
  const request: Asked =
    given.report === undefined ? { file: file ?? "-" } : { report: given.report };
  const flags: DataFlags = {
    root: given.root,
    data: given.data,
    value: given.value,
    values: given.values,
    failOn: failOnFlag(given["fail-on"], usage),
    json: given.json === true,
    onWarnings: (warnings) => {
      io.stderr.write(warningsText(warnings, given.json === true, shown.name));
    },
  };
  const settings = await commandSettings(given.config, io.env, shown);
  if (command === "validate") return validate(request, flags, io, settings);
  const autoInstall = settings.browser.autoInstall || given["auto-install"] === true;
  return render(request, { ...flags, output: given.output, autoInstall }, io, {
    settings,
    name: shown.name,
  });
}

/**
 * Runs the command line with its arguments, without the program name, and returns the exit code.
 * Every failure is reported on standard error, as text or with --json as one JSON object; nothing
 * shows a stack trace.
 */
export async function runCli(args: string[], io: Io): Promise<ExitCode> {
  // until the settings are read, a problem is reported under these
  const shown: Shown = { name: displayName(io.env), branding: DEFAULT_BRANDING };
  const [first, ...rest] = args;
  try {
    Object.assign(
      shown,
      shownOf(io.env, settingsSkippingProblems(await readSettings(io.env)).branding),
    );
    const { name, branding } = shown;
    if (first === "--version") {
      io.stdout.write(`${packageVersion()}\n${versionLine()}\n${await versionLevelLine(io.env)}\n`);
      return EXIT_CODES.ok;
    }
    if (first === "-h" || first === "--help") {
      io.stdout.write(helpText("overview", name, branding));
      return EXIT_CODES.ok;
    }
    // without a command, the help goes where errors go, and the exit code says it is wrong usage
    if (first === undefined) {
      io.stderr.write(helpText("overview", name, branding));
      return EXIT_CODES.usage;
    }
    if (!isCommand(first)) {
      throw usageError(`"${first}" is not a command.`, `Run "${COMMAND} --help" for the commands.`);
    }
    return await run(first, rest, io, shown);
  } catch (error) {
    const { exit, problem } = problemOf(error, shown.branding);
    // read from the arguments themselves, also when parsing them failed; "--" ends the options
    const options = args.includes("--") ? args.slice(0, args.indexOf("--")) : args;
    io.stderr.write(report(withOptionHint(problem), options.includes("--json"), shown.name));
    return exit;
  }
}
