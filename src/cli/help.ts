// The help of the command line, with the display name in its usage lines and text, the command
// where it says what to type (name.ts), and the operator's docs link and support line under the
// overview (branding.ts).
// docs/reference/cli.md describes the same commands and options for readers of the docs.
import { DEFAULT_BRANDING, docsLink, type Branding } from "../engine/index.ts";
import { COMMAND } from "./name.ts";

const OVERVIEW = `Usage: {name} <command> [options]

Prints reports to PDF from a render request: a report, and optionally a template and design
tokens, as JSON.

Commands:
  example [name]      Write an example's files into the current folder: start here.
  render [request]    Print a render request to a PDF.
  validate [request]  Check a render request and its data as render does, without printing.
  reports             List the reports a request may name, and what each takes.
  templates           List the templates a request may name.
  install-browser     Install the print browser once, or check it.
  explain <code>      Say what an error's or a warning's code means and what to do.
  token new           Make an API token for the REST server.
  mcp                 Serve the MCP tools over standard input and output.

Options:
  -h, --help          Show this help, or a command's with "{command} <command> --help".
  --version           Show the version and whether the print browser is installed.

Exit codes: 0 done, 1 the request cannot be rendered as sent, 2 wrong usage or a wrong
setting, 3 a file cannot be read or written, 4 the print browser cannot be installed or
started, 5 an unexpected error.`;

const REQUEST = `The request is a JSON file, or standard input when it is "-" or left out.`;

const JSON_OPTION = `  --json              Write an error as one JSON object to standard error.`;

const JSON_WARNINGS_OPTION = `  --json              Write an error, or the warnings, as one JSON object to standard
                      error.`;

const CONFIG_OPTION = `  --config <file>     The configuration file with the operator's settings. Default: the
                      file PAGESTONE_CONFIG names, if any. A variable such as
                      PAGESTONE_LIMITS_BUDGET_PAGES wins over the file.`;

const AUTO_INSTALL_OPTION = `  --auto-install      Install a missing print browser without asking, as the setting
                      browser.autoInstall does.`;

const DATA_OPTIONS = `  --report <name>     A report of the folder reports.dir names, in place of a request:
                      give its values and data with the options below.
  --template <name or folder>
                      Print with this template in place of the request's: one
                      "templates" lists, or the folder of one by its path.
  --data <name>=<file>
                      The content of the data set <name> that the request names
                      without content. Once per data set.
  --root <folder>     The folder every --data file must lie in. Default: the request
                      file's folder; for standard input or --report, the current
                      folder.
  --value <name>=<text>
                      A named value the report declares: a text, a number such as
                      99.95 or a date such as 2026-12-31. Once per value.
  --values <file>     A JSON file with named values: one object, each value under its
                      name. A --value wins over it, and both win over the request's.
  --fail-on <level>   warning: fail on any warning, with no PDF. critical: print with
                      warnings. Only stricter than the operator's render.failOn.`;

const RENDER = `Usage: {name} render [request] [options]

Prints a render request to a PDF. ${REQUEST}

Without the print browser, it asks in a terminal whether to install it, and elsewhere
says how to install it; with --auto-install or browser.autoInstall, it installs it.

Options:
  -o, --output <file> Write the PDF to this file. Without it, or with "-", the PDF goes
                      to standard output, unless that is a terminal.
${DATA_OPTIONS}
${AUTO_INSTALL_OPTION}
${CONFIG_OPTION}
${JSON_WARNINGS_OPTION}
  -h, --help          Show this help.

Examples:
  {command} render report.json -o report.pdf
  {command} render report.json --fail-on warning --json -o report.pdf
  {command} render --report monthly-sla --data sla=sla.csv -o sla.pdf`;

const VALIDATE = `Usage: {name} validate [request] [options]

Checks a render request against the schemas and lists every error. Then reads its data
sets and renders its blocks as render does, charts included, and stops at the first error.
It prints no PDF: it lists the warnings and says the request is valid. Diagrams, which it
does not draw or measure, and the template are left to render. ${REQUEST}

Options:
${DATA_OPTIONS}
${CONFIG_OPTION}
  --json              Write an error as one JSON object to standard error. A valid
                      request is the line {"valid":true} on standard output, with its
                      "warnings" when it has any.
  -h, --help          Show this help.

Examples:
  {command} validate report.json
  {command} validate report.json --fail-on warning --data sales=sales.csv`;

const EXAMPLE = `Usage: {name} example [name] [options]

Writes the files of an example into the current folder, says what each is and which command
prints it. Without a name, it writes the showcase: a CSV file, and a request with a report
and a design. It never replaces a file: if one of them, or the PDF, is there, it writes nothing.

Options:
  --list              Name every example and what it prints; write nothing.
  --json              Write the names of the files and the next command as one JSON object,
                      and an error as one JSON object to standard error.
  -h, --help          Show this help.

Examples:
  {command} example
  {command} example invoice`;

const REPORTS = `Usage: {name} reports [options]

Lists the reports of the folder the setting reports.dir names: what each shows, the values
it takes, and its data sets with the columns it checks. A request names one of them in
place of its report, and render and validate take it with --report. A broken report or
template is named after the list, and the command then fails: so the folders can be checked
before a restart.

Options:
${CONFIG_OPTION}
  --json              Write the list as one JSON object, as GET /v1/reports answers it,
                      and an error as one JSON object to standard error.
  -h, --help          Show this help.

Example:
  {command} reports --config config.json`;

const TEMPLATES = `Usage: {name} templates [options]

Lists the templates a request may name: the built-in ones and those of the folder the
setting templates.dir names, with the template each extends. render and validate take one
with --template. A broken template is named after the list, and the command then fails.

Options:
${CONFIG_OPTION}
  --json              Write the list as one JSON object, as GET /v1/templates answers it,
                      and an error as one JSON object to standard error.
  -h, --help          Show this help.

Example:
  {command} templates --config config.json`;

const EXPLAIN = `Usage: {name} explain <code> [options]

Says what the code of an error or a warning means: its level, what happened, what to do,
an example where one helps, and the docs page with more. A name that is no code gets the
nearest codes.

Options:
  --json              Write the entry, or an error, as one JSON object.
  -h, --help          Show this help.

Example:
  {command} explain chart-labels-skipped`;

const INSTALL_BROWSER = `Usage: {name} install-browser [options]

Installs the print browser once: Chrome Headless Shell of the Playwright version {name}
uses. It first lists the files, from where and to where; files installed already are not
downloaded again. It shows the size of each download as it starts, removes the builds
no installed version uses any more, and at the end starts the browser once with its
sandbox. Without this command, only a yes in the terminal or browser.autoInstall
installs it.

Options:
  --dry-run           Only list the files, from where and to where; download nothing.
  --check             Download nothing: show the build, its folder and whether it is
                      installed, then start it once and say whether it starts with its
                      sandbox, which layers of it run, and the level browser.sandbox sets.
${CONFIG_OPTION}
${JSON_OPTION}
  -h, --help          Show this help.`;

const TOKEN = `Usage: {name} token new --name <name> --scope <scope> [options]

Makes an API token for the REST server. It prints the token once, and the entry for
auth.tokens in the configuration file, which holds only the token's hash. Copy the entry
into the file and restart the server. It writes no file and reads no configuration.

Options:
  --name <name>       The token's name: unique, it names the caller. Required.
  --scope <scope>     What the token allows. Once per scope; at least one:
                      render, reports:create, reports:change, reports:delete,
                      reports:manage, or a set of them: user (all but
                      reports:manage) or manager (all).
  --owner <name>      For a token that replaces another: the owner in that one's entry,
                      or its name if it has none, so that the new one keeps its
                      reports. Without it, the token's own name.
  --expires <day>     The last day the token is valid, written YYYY-MM-DD, in UTC.
                      Without it, the token has no end.
  --json              Write the token and the entry as one JSON object, and an error
                      as one JSON object to standard error.
  -h, --help          Show this help.`;

const MCP = `Usage: {name} mcp --output <folder> [options]

Serves the MCP tools over standard input and output, for a client that starts {name} as
a program: list_reports, list_templates, validate_report, render_report and get_schema.
Each PDF goes into a new file in the output folder, and the tool's result links it. A
render runs while the call waits, within limits.jobTimeoutMs; for larger reports use the
REST server's MCP endpoint. The server runs until the client closes standard input.

Options:
  -o, --output <folder>
                      The folder the PDFs go into. It must exist. Required.
  --auto-install      Install a missing print browser before serving, as the setting
                      browser.autoInstall does. Without either, a render without it
                      fails and says how to install it.
${CONFIG_OPTION}
${JSON_OPTION}
  -h, --help          Show this help.`;

export type HelpTopic =
  | "overview"
  | "example"
  | "reports"
  | "templates"
  | "render"
  | "validate"
  | "explain"
  | "install-browser"
  | "token"
  | "mcp";

const TEXTS: Readonly<Record<HelpTopic, string>> = {
  overview: OVERVIEW,
  example: EXAMPLE,
  render: RENDER,
  validate: VALIDATE,
  reports: REPORTS,
  templates: TEMPLATES,
  explain: EXPLAIN,
  "install-browser": INSTALL_BROWSER,
  token: TOKEN,
  mcp: MCP,
};

/** The lines under the overview: the docs page of the command line and the support line, if set. */
function footer(branding: Branding): string[] {
  const docs = docsLink(branding, "reference/cli/");
  return [docs === undefined ? undefined : `Docs: ${docs}`, branding.support ?? undefined].filter(
    (line) => line !== undefined,
  );
}

/** The help of a topic under the display name `name`; the overview ends with `branding`'s links. */
export function helpText(
  topic: HelpTopic,
  name: string,
  branding: Branding = DEFAULT_BRANDING,
): string {
  const text = TEXTS[topic].replaceAll("{name}", () => name).replaceAll("{command}", COMMAND);
  const end = topic === "overview" ? footer(branding) : [];
  return `${[text, ...(end.length === 0 ? [] : ["", ...end])].join("\n")}\n`;
}
