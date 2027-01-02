// The commands of the command line and the options each takes, read with parseArgs of Node.js.
import { parseArgs, type ParseArgsConfig } from "node:util";
import { COMMAND } from "./name.ts";
import { usageError } from "./problems.ts";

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

/** The option of a command that takes another template than the request's. */
const TEMPLATE = { template: { type: "string" } } as const satisfies ParseArgsConfig["options"];

/** The options of a command that prints a request. */
const PRINT = {
  ...COMMON,
  ...SETTINGS,
  ...DATA,
  ...AUTO_INSTALL,
  output: { type: "string", short: "o" },
} as const satisfies ParseArgsConfig["options"];

const OPTIONS = {
  render: { ...PRINT, ...TEMPLATE },
  validate: { ...COMMON, ...SETTINGS, ...DATA, ...TEMPLATE },
  mcp: { ...COMMON, ...SETTINGS, ...AUTO_INSTALL, output: { type: "string", short: "o" } },
  "install-browser": {
    ...COMMON,
    ...SETTINGS,
    "dry-run": { type: "boolean" },
    check: { type: "boolean" },
  },
  reports: { ...COMMON, ...SETTINGS },
  templates: { ...COMMON, ...SETTINGS },
  explain: COMMON,
  example: { ...COMMON, list: { type: "boolean" } },
  "template new": { ...COMMON, dir: { type: "string" } },
  "template example": { ...COMMON, dir: { type: "string" }, list: { type: "boolean" } },
  "template preview": PRINT,
  "template check": { ...COMMON, ...SETTINGS },
  template: COMMON,
  token: {
    ...COMMON,
    name: { type: "string" },
    owner: { type: "string" },
    scope: { type: "string", multiple: true },
    expires: { type: "string" },
  },
} as const satisfies Record<string, ParseArgsConfig["options"]>;

export type Command = keyof typeof OPTIONS;

/**
 * The command the arguments start with, and the arguments after it: of two words, such as
 * `template new`, where the two name one. Undefined for no command.
 */
export function commandOf([first = "", ...rest]: readonly string[]):
  { readonly command: Command; readonly args: string[] } | undefined {
  const two = `${first} ${rest[0] ?? ""}`;
  const isCommand = (word: string): word is Command => Object.hasOwn(OPTIONS, word);
  if (isCommand(two)) return { command: two, args: rest.slice(1) };
  return isCommand(first) ? { command: first, args: rest } : undefined;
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

/** The arguments of a command, or a usage error that names the help. */
export function parse(command: Command, args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      options: OPTIONS[command],
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    throw usageError(
      parseMessage(error, command),
      `Run "${COMMAND} ${command} --help" for the options.`,
    );
  }
}
