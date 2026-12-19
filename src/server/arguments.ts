// The arguments of the command `pagestone-server` (#450). The server takes none: the configuration
// file PAGESTONE_CONFIG names and the PAGESTONE_ variables set everything. It answers --help and
// --version, and refuses any other argument, so that a mistyped option does not start a server
// that ignores it. docs/reference/rest-api.md#starting-the-server says the same for readers.
import {
  docsLink,
  packageVersion,
  readSettings,
  settingsSkippingProblems,
  type Branding,
} from "../engine/index.ts";
import { SERVICE } from "./log.ts";
import { SETTINGS_EXIT_CODE } from "./settings.ts";

const HELP = `Usage: ${SERVICE}

Runs the REST server. It takes no arguments: the configuration file that PAGESTONE_CONFIG
names, and environment variables such as PAGESTONE_SERVER_PORT, which win, set everything.

Options:
  -h, --help    Show this help.
  --version     Show the version.

Exit codes: 0 done or stopped, 1 it cannot listen, use jobs.dir or start the print
browser, 2 a wrong argument or setting.`;

/** The options it answers. */
const OPTIONS: readonly string[] = ["-h", "--help", "--version"];

/** Where the command writes, and its environment. */
interface ArgumentsIo {
  readonly env: NodeJS.ProcessEnv;
  readonly stdout: { write(text: string): unknown };
  readonly stderr: { write(text: string): unknown };
}

/**
 * The operator's branding from the configuration file and the variables, a wrong value at its
 * default: the start names every wrong one.
 */
async function brandingOf(env: NodeJS.ProcessEnv): Promise<Branding> {
  return settingsSkippingProblems(await readSettings(env)).branding;
}

/**
 * Answers the command's arguments: the exit code once it wrote the help, the version or why an
 * argument is wrong, or undefined when there are none and the server starts.
 */
export async function answerArguments(
  args: readonly string[],
  io: ArgumentsIo,
): Promise<number | undefined> {
  const [first] = args;
  if (first === undefined) return undefined;
  if (args.length === 1 && (first === "-h" || first === "--help")) {
    const docs = docsLink(await brandingOf(io.env), "reference/rest-api/");
    io.stdout.write(`${HELP}${docs === undefined ? "" : `\n\nDocs: ${docs}`}\n`);
    return 0;
  }
  if (args.length === 1 && first === "--version") {
    io.stdout.write(`${packageVersion()}\n`);
    return 0;
  }
  const wrong = args.find((arg) => !OPTIONS.includes(arg));
  const why =
    wrong === undefined
      ? "takes --help or --version alone"
      : `takes no arguments besides --help and --version, but got ${JSON.stringify(wrong)}`;
  io.stderr.write(
    `${SERVICE} ${why}. The configuration file and environment variables such as ` +
      `PAGESTONE_SERVER_PORT set everything. Run "${SERVICE} --help".\n`,
  );
  return SETTINGS_EXIT_CODE;
}
