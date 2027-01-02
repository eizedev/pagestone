// The command line `pagestone`: `example` writes the files of an example, `render` prints a render request to a PDF, `validate` checks one,
// `install-browser` installs the print browser once, `reports` lists the reports a request may name, `explain` prints what a code means, `token
// new` makes an API token for the REST server, and `mcp` serves the MCP tools over standard input
// and output. The operator's branding comes from the settings (docs/reference/branding.md): its
// name, links and support line.
// It uses the engine and mcp, and imports nothing from server (eslint.config.js checks it). bin.ts
// runs it; this module does nothing on import, so tests and the package check can load it.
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
import { jsonLine, problemText, textLines, warningsText } from "./output.ts";
import { commandOf, parse, type Command } from "./options.ts";
import { checkTemplate } from "./template-check.ts";
import { previewTemplate } from "./template-preview.ts";
import { exampleTemplate, newTemplate, type TemplateOptions } from "./template.ts";
import { ensureBrowser, installBrowser, levelLine, versionLine } from "./browser.ts";
import { render, validate, type Asked, type DataFlags, type Io } from "./commands.ts";
import { serveMcp } from "./mcp.ts";
import { showReports } from "./reports.ts";
import { chosenTemplate, sourceLine } from "./template-option.ts";
import { showTemplates } from "./templates.ts";
import { tokenNew, type TokenOptions } from "./token.ts";
import { settingsFrom, settingsOf } from "./settings.ts";
import {
  DEFAULT_BRANDING,
  FAIL_ON,
  fontFindings,
  packageVersion,
  readSettings,
  renamed,
  settingsSkippingProblems,
  type Branding,
  type Code,
  type Settings,
  type FailOn,
} from "../engine/index.ts";

export type { Io } from "./commands.ts";

/** The level --fail-on names, or a usage error. */
function failOnFlag(given: string | undefined, usage: string): FailOn | undefined {
  if (given === undefined || (FAIL_ON as readonly string[]).includes(given)) {
    return given as FailOn | undefined;
  }
  throw usageError(`--fail-on takes ${FAIL_ON.join(" or ")}.`, usage);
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

/** The commands that write a template's folder. */
const WRITERS = {
  "template new": newTemplate,
  "template example": exampleTemplate,
} as const;

const writes = (command: Command): command is keyof typeof WRITERS =>
  Object.hasOwn(WRITERS, command);

/** Runs one command with the request it names. */
async function run(
  command: Command,
  args: readonly string[],
  io: Io,
  shown: Shown,
): Promise<ExitCode> {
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
  if (command === "template") throw usageError("Give a command of template.", usage);
  if (writes(command)) {
    const write = WRITERS[command];
    io.stdout.write(await write(positionals, values as TemplateOptions, branding.schemaBaseUrl));
    return EXIT_CODES.ok;
  }
  if (command === "reports" || command === "templates" || command === "template check") {
    return runReading(command, { values, positionals }, io, shown);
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

/** Runs a command that reads the settings and prints no report: reports, templates, or template check. */
async function runReading(
  command: "reports" | "templates" | "template check",
  { values, positionals }: { values: object; positionals: string[] },
  io: Io,
  shown: Shown,
): Promise<ExitCode> {
  const usage = `Run "${COMMAND} ${command} --help" for the usage.`;
  const [given, second] = positionals;
  const { config, json = false } = values as { config?: string; json?: boolean };
  if (command !== "template check") {
    if (given !== undefined) throw usageError(`${command} takes no name.`, usage);
    const show = command === "reports" ? showReports : showTemplates;
    show(await commandSettings(config, io.env, shown), json, io.stdout);
    return EXIT_CODES.ok;
  }
  if (given === undefined || second !== undefined) throw usageError("Give one template.", usage);
  return checkTemplate(given, io, await commandSettings(config, io.env, shown), json);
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
  template?: string;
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

/** The options that give a request its data and its values. */
const dataOptions = ({ root, data, value, values }: RequestValues) => ({
  root,
  data,
  value,
  values,
});

/**
 * The template --template names, with the settings it is on offer in, or the settings `read` alone
 * without the option. Says on standard error which folder it is: standard output may be the PDF. With
 * `json`, it does so only for a folder that wins over a template on offer, as a JSON line of its own, so
 * that standard error holds one object otherwise.
 */
async function printedWith(
  given: string | undefined,
  read: Settings,
  io: Io,
  json: boolean,
): Promise<{ readonly settings: Settings; readonly name?: string }> {
  if (given === undefined) return { settings: read };
  const chosen = await chosenTemplate(given, read);
  const { name, folder, wins } = chosen;
  const source = sourceLine(chosen);
  if (json && wins === true) io.stderr.write(jsonLine({ template: name, folder }));
  if (!json && source !== undefined) io.stderr.write(textLines([source]));
  return chosen;
}

/** Runs render or validate with the request its arguments name, a report, or standard input. */
async function runRequest(
  command: "render" | "validate" | "template preview",
  parsed: { values: object; positionals: string[] },
  io: Io,
  shown: Shown,
): Promise<ExitCode> {
  const usage = `Run "${COMMAND} ${command} --help" for the usage.`;
  const previews = command === "template preview";
  const [previewed, ...requests] = previews ? parsed.positionals : ["", ...parsed.positionals];
  if (previewed === undefined) throw usageError("Give a template.", usage);
  if (requests.length > 1) throw usageError("Give one request.", usage);
  const given = parsed.values as RequestValues;
  const [file] = requests;
  if (given.report !== undefined && file !== undefined) {
    throw usageError("Give a request or --report, not both.", usage);
  }
  const request: Asked =
    given.report === undefined ? { file: file ?? "-" } : { report: given.report };
  const failOn = failOnFlag(given["fail-on"], usage);
  const json = given.json === true;
  const read = await commandSettings(given.config, io.env, shown);
  const { settings, name: template } = await printedWith(given.template, read, io, json);
  const flags: DataFlags = {
    ...dataOptions(given),
    template,
    failOn,
    json,
    onWarnings: (warnings) => {
      io.stderr.write(warningsText(warnings, fontFindings(settings), json, shown.name));
    },
  };
  if (command === "validate") return validate(request, flags, io, settings);
  const autoInstall = settings.browser.autoInstall || given["auto-install"] === true;
  const printing = { ...flags, output: given.output, autoInstall };
  const by = { settings, name: shown.name };
  return previews
    ? previewTemplate(
        previewed,
        file === undefined && given.report === undefined ? undefined : request,
        printing,
        io,
        by,
      )
    : render(request, printing, io, by);
}

/**
 * Runs the command line with its arguments, without the program name, and returns the exit code.
 * Every failure is reported on standard error, as text or with --json as one JSON object; nothing
 * shows a stack trace.
 */
export async function runCli(args: string[], io: Io): Promise<ExitCode> {
  // until the settings are read, a problem is reported under these
  const shown: Shown = { name: displayName(io.env), branding: DEFAULT_BRANDING };
  const [first] = args;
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
    const asked = commandOf(args);
    if (asked === undefined) {
      throw usageError(`"${first}" is not a command.`, `Run "${COMMAND} --help" for the commands.`);
    }
    return await run(asked.command, asked.args, io, shown);
  } catch (error) {
    const { exit, problem } = problemOf(error, shown.branding);
    // read from the arguments themselves, also when parsing them failed; "--" ends the options
    const options = args.includes("--") ? args.slice(0, args.indexOf("--")) : args;
    io.stderr.write(problemText(withOptionHint(problem), options.includes("--json"), shown.name));
    return exit;
  }
}
