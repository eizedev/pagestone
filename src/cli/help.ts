// The help of the command line, with the display name in place of the command (name.ts).
// docs/reference/cli.md describes the same commands and options for readers of the docs.

const OVERVIEW = `Usage: {name} <command> [options]

Prints reports to PDF from a render request: a report, and optionally a template and design
tokens, as JSON.

Commands:
  render [request]    Print a render request to a PDF.
  validate [request]  Check a render request against the schemas, without printing.

Options:
  -h, --help          Show this help, or a command's with "{name} <command> --help".
  --version           Show the version.

Exit codes: 0 done, 1 the request cannot be rendered as sent, 2 wrong usage, 3 a file
cannot be read or written, 4 the PDF engine failed, 5 an unexpected error.`;

const REQUEST = `The request is a JSON file, or standard input when it is "-" or left out.`;

const JSON_OPTION = `  --json              Write an error as one JSON object to standard error.`;

const RENDER = `Usage: {name} render [request] [options]

Prints a render request to a PDF. ${REQUEST}

Options:
  -o, --output <file> Write the PDF to this file. Without it, or with "-", the PDF goes
                      to standard output, unless that is a terminal.
  --data <name>=<file>
                      The content of the data set <name> that the request names
                      without content. Once per data set.
  --root <folder>     The folder every --data file must lie in. Default: the request
                      file's folder; for standard input, the current folder.
${JSON_OPTION}
  -h, --help          Show this help.`;

const VALIDATE = `Usage: {name} validate [request] [options]

Checks a render request against the schemas and lists every error, without printing.
${REQUEST}

Options:
${JSON_OPTION}
  -h, --help          Show this help.`;

export type HelpTopic = "overview" | "render" | "validate";

const TEXTS: Readonly<Record<HelpTopic, string>> = {
  overview: OVERVIEW,
  render: RENDER,
  validate: VALIDATE,
};

/** The help of a topic, with `name` as the command. */
export function helpText(topic: HelpTopic, name: string): string {
  return `${TEXTS[topic].replaceAll("{name}", () => name)}\n`;
}
