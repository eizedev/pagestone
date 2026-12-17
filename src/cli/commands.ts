// The two commands: `validate` checks a request against the schemas, `render` prints it. Both read
// the request the same way, from a file or standard input, bounded before it is parsed.
import { dirname, resolve } from "node:path";
import {
  BLOCK_LIMITS,
  brandingLogo,
  createChromiumEngine,
  DATA_LIMITS,
  renderPdf,
  REQUEST_DATA_LIMITS,
  validateRequest,
  type Branding,
  type Picture,
  type RenderRequest,
} from "../engine/index.ts";
import {
  openRoot,
  readGivenFile,
  readLimited,
  readUnderRoot,
  writeOutput,
  writeStream,
  type Root,
} from "./files.ts";
import { COMMAND } from "./name.ts";
import { CliError, EXIT_CODES, fileError, usageError, type ExitCode } from "./problems.ts";

/** The streams and environment a command works with: the process's, or a test's. */
export interface Io {
  readonly stdin: AsyncIterable<Uint8Array | string>;
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly stderr: NodeJS.WritableStream;
  readonly env: NodeJS.ProcessEnv;
}

/**
 * The most bytes of a request the command line reads. The server bounds the size of a request
 * with its settings (#30); a file on disk gets the same kind of bound, so a wrong file, such as a
 * large log, is refused before it is parsed. Inline data sets hold at most 32 MiB together
 * (REQUEST_DATA_LIMITS); twice that leaves room for the report, which for a hundred pages is
 * well under 1 MiB.
 */
const REQUEST_BYTES = 64 * 1024 * 1024;

/** "Standard input" for "-", else the path as it was given: how messages name the request. */
const shownAs = (request: string) => (request === "-" ? "Standard input" : request);

/** The request, parsed as JSON and checked against the schemas. */
async function readRequest(request: string, io: Io): Promise<RenderRequest> {
  const bytes =
    request === "-"
      ? await readLimited(io.stdin, REQUEST_BYTES, shownAs(request))
      : await readGivenFile(request, REQUEST_BYTES);
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    // the parser's message quotes the text near the error, which may be data: it is not shown
    throw new CliError(EXIT_CODES.input, {
      code: "request-syntax",
      message: `${shownAs(request)} is not JSON in UTF-8.`,
      hint: "Check the file with a JSON tool, such as jq.",
    });
  }
  const checked = validateRequest(document);
  if (!checked.valid) {
    throw new CliError(EXIT_CODES.input, {
      code: "request-invalid",
      message: `${shownAs(request)} is not a valid render request.`,
      errors: checked.errors,
    });
  }
  return checked.value;
}

/** Checks the request, and says so when it is valid. */
export async function validate(request: string, io: Io): Promise<ExitCode> {
  await readRequest(request, io);
  io.stdout.write(`${shownAs(request)} is a valid render request.\n`);
  return EXIT_CODES.ok;
}

export interface RenderFlags {
  readonly output: string | undefined;
  readonly root: string | undefined;
  /** `<name>=<file>` for each data set whose content is a file. */
  readonly data: readonly string[] | undefined;
}

/** The data set name and the file of each --data, each name once. */
function dataFiles(flags: RenderFlags): Map<string, string> {
  const files = new Map<string, string>();
  const hint = `Write --data <name>=<file>, once per data set. Run "${COMMAND} render --help" for the usage.`;
  for (const given of flags.data ?? []) {
    const at = given.indexOf("=");
    const set = given.slice(0, Math.max(at, 0));
    if (set === "" || at === given.length - 1) {
      throw usageError(`--data ${given} names no data set or no file.`, hint);
    }
    if (files.has(set)) throw usageError(`--data names the data set ${set} twice.`, hint);
    files.set(set, given.slice(at + 1));
  }
  return files;
}

/**
 * The content of each data set given with --data, read from under the root: each file within the
 * data limit, and all of them within the request's, before the engine reads any.
 */
async function readData(files: Map<string, string>, root: Root): Promise<Map<string, Uint8Array>> {
  const contents = new Map<string, Uint8Array>();
  let total = 0;
  for (const [set, file] of files) {
    const content = await readUnderRoot(root, file, DATA_LIMITS.bytes);
    total += content.byteLength;
    if (total > REQUEST_DATA_LIMITS.bytes) {
      throw fileError(
        "file-too-large",
        `The data files have more than ${String(REQUEST_DATA_LIMITS.bytes)} bytes together, the limit.`,
      );
    }
    contents.set(set, content);
  }
  return contents;
}

/** The root folder: the one given, else the request file's folder, else the current folder. */
function rootOf(request: string, flags: RenderFlags): Promise<Root> {
  return openRoot(flags.root ?? (request === "-" ? "." : dirname(resolve(request))));
}

/** The operator's logo from the file the branding setting `logo` names, checked; none without one. */
async function readLogo(branding: Branding): Promise<Picture | undefined> {
  if (branding.logo === null) return undefined;
  return brandingLogo(await readGivenFile(branding.logo, BLOCK_LIMITS.imageBytes), branding);
}

/**
 * Prints the request and writes the PDF, only once it is finished and checked, with `branding`'s
 * producer and logo.
 */
export async function render(
  request: string,
  flags: RenderFlags,
  io: Io,
  branding: Branding,
): Promise<ExitCode> {
  const output = flags.output === "-" ? undefined : flags.output;
  if (output === undefined && io.stdout.isTTY === true) {
    throw usageError(
      "The PDF would go to the terminal.",
      `Give a file with --output, or send standard output to a file: ${COMMAND} render request.json > report.pdf`,
    );
  }
  const files = dataFiles(flags);
  // the operator's file first: a wrong one stops every render, whatever the request
  const logo = await readLogo(branding);
  const parsed = await readRequest(request, io);
  const root = await rootOf(request, flags);
  const contents = await readData(files, root);
  const engine = createChromiumEngine();
  let pdf: Uint8Array;
  try {
    const options = { engine, contents, branding };
    pdf = await renderPdf(parsed, logo === undefined ? options : { ...options, logo });
  } finally {
    await engine.close();
  }
  await (output === undefined ? writeStream(io.stdout, pdf) : writeOutput(output, pdf));
  return EXIT_CODES.ok;
}
