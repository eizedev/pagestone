// The two commands: `validate` checks a request as a render reads it, `render` prints it. Both read
// the request the same way, from a file or standard input, bounded before it is parsed, and its
// data sets from files under one root.
import { dirname, resolve } from "node:path";
import {
  BLOCK_LIMITS,
  checkRender,
  chromiumOptionsOf,
  createChromiumEngine,
  type FailOn,
  failOnOf,
  type LimitAdvice,
  limitHint,
  isPlainObject,
  notJson,
  parseDocument,
  parseRequest,
  type Picture,
  readBrandingLogo,
  renderOptionsOf,
  renderPdf,
  type RenderRequest,
  type RenderWarning,
  type Settings,
  validateOptionsOf,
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
import { validity } from "../mcp/index.ts";
import { jsonLine } from "./output.ts";
import { canAsk, ensureBrowser, warnTo } from "./browser.ts";
import { COMMAND } from "./name.ts";
import { CliError, EXIT_CODES, fileError, usageError, type ExitCode } from "./problems.ts";

/** The streams and environment a command works with: the process's, or a test's. */
export interface Io {
  readonly stdin: AsyncIterable<Uint8Array | string> & { readonly isTTY?: boolean };
  readonly stdout: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly stderr: NodeJS.WritableStream & { readonly isTTY?: boolean };
  readonly env: NodeJS.ProcessEnv;
}

/**
 * What a command prints or checks: a request in a file, "-" for standard input, or a report of
 * reports.dir by its name, which stands for a request that holds nothing else.
 */
export type Asked = { readonly file: string } | { readonly report: string };

/** How messages name what was asked for: the path as it was given, "Standard input" for "-". */
function shownAs(asked: Asked): string {
  if ("report" in asked) return `The request for the report ${JSON.stringify(asked.report)}`;
  return asked.file === "-" ? "Standard input" : asked.file;
}

/** The bytes of the request `asked` names, within the limit of a request. */
function requestBytes(asked: Asked, io: Io, limit: number): Promise<Uint8Array> {
  if ("report" in asked) {
    const request = { schemaVersion: 1, report: asked.report };
    return Promise.resolve(new TextEncoder().encode(JSON.stringify(request)));
  }
  const { file } = asked;
  return file === "-" ? readLimited(io.stdin, limit, shownAs(asked)) : readGivenFile(file, limit);
}

/** What to do about a file over `limit`, the value of `setting`: the hint of its file-too-large. */
const raise = (setting: LimitAdvice["setting"], limit: number) =>
  limitHint({ ways: ["Send less"], setting }, limit, "operator");

/** The bytes `read` gives within `limit`, or its file-too-large with the setting as its hint. */
async function within<T>(
  read: Promise<T>,
  setting: LimitAdvice["setting"],
  limit: number,
): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (!(error instanceof CliError) || error.problem.code !== "file-too-large") throw error;
    throw fileError("file-too-large", error.problem.message, raise(setting, limit));
  }
}

/** The request, parsed as JSON and checked against the schemas, as the settings say. */
async function readRequest(
  asked: Asked,
  flags: DataFlags,
  io: Io,
  settings: Settings,
): Promise<{ readonly request: RenderRequest; readonly report?: string }> {
  const limit = settings.requestBytes;
  const bytes = await within(requestBytes(asked, io, limit), "limits.requestBytes", limit);
  const values = await readValues(flags, settings);
  const parsed = parseRequest(bytes, {
    ...validateOptionsOf(settings),
    ...(values === undefined ? {} : { values }),
  });
  if ("request" in parsed) return parsed;
  throw new CliError(
    parsed.code === "request-syntax"
      ? {
          code: parsed.code,
          ...notJson(shownAs(asked), parsed.fault),
          ...("file" in asked && asked.file === "-" && parsed.fault.kind === "empty"
            ? { hint: "Give the request's file, such as request.json, or pipe the request in." }
            : {}),
        }
      : {
          code: parsed.code,
          message: `${shownAs(asked)} is not a valid render request.`,
          errors: parsed.errors,
        },
  );
}

/**
 * Where the data sets of a request come from, and what is done with its warnings: `validate` and
 * `render` take both.
 */
export interface DataFlags {
  readonly root: string | undefined;
  /** `<name>=<file>` for each data set whose content is a file. */
  readonly data: readonly string[] | undefined;
  /** --value: `<name>=<text>` for each named value of the report. */
  readonly value: readonly string[] | undefined;
  /** --values: a JSON file with named values, which --value wins over; more than one is refused. */
  readonly values: readonly string[] | undefined;
  /** --fail-on: stricter than the operator's render.failOn, never looser. */
  readonly failOn: FailOn | undefined;
  /** Says the report's warnings, once there are any. */
  readonly onWarnings: (warnings: readonly RenderWarning[]) => void;
  /** --json: validate answers in one JSON line on standard output, its warnings in it. */
  readonly json: boolean;
}

/** `<name>=<text>` as an option gives it, split at the first `=`; an empty name when it has none. */
function assigned(given: string): [name: string, text: string] {
  const at = given.indexOf("=");
  return [given.slice(0, Math.max(at, 0)), given.slice(at + 1)];
}

/** The named values of --value and --values together, or undefined without either. */
async function readValues(
  flags: DataFlags,
  settings: Settings,
): Promise<Record<string, unknown> | undefined> {
  if (flags.value === undefined && flags.values === undefined) return undefined;
  const given = new Map<string, string>();
  const hint = `Write --value <name>=<text>, once per value. Run "${COMMAND} render --help" for the usage.`;
  for (const option of flags.value ?? []) {
    const [name, text] = assigned(option);
    // the message leaves out what was typed: it may hold the value
    if (name === "") throw usageError("A --value has no name or no =.", hint);
    if (given.has(name)) throw usageError(`--value names the value ${name} twice.`, hint);
    given.set(name, text);
  }
  const [path, second] = flags.values ?? [];
  if (second !== undefined) {
    throw usageError(
      "--values is given twice.",
      `Give one file, and single values with --value. Run "${COMMAND} render --help" for the usage.`,
    );
  }
  const file = path === undefined ? {} : await valuesFile(path, settings);
  return { ...file, ...Object.fromEntries(given) };
}

/** The values in the JSON file `path`: one object, each value under its name. */
async function valuesFile(path: string, settings: Settings): Promise<Record<string, unknown>> {
  const limit = settings.requestBytes;
  const bytes = await within(readGivenFile(path, limit), "limits.requestBytes", limit);
  const parsed = parseDocument(bytes);
  if ("document" in parsed && isPlainObject(parsed.document)) return parsed.document;
  const hint = 'Write one object with each value under its name, such as {"customer": "Acme"}.';
  if ("document" in parsed) {
    throw new CliError({ code: "request-invalid", message: `${path} is no JSON object.`, hint });
  }
  throw new CliError(
    parsed.code === "request-syntax"
      ? {
          code: parsed.code,
          ...(parsed.fault.kind === "empty"
            ? { message: `${path} is empty: it holds no values.`, hint }
            : notJson(path, parsed.fault)),
        }
      : { code: parsed.code, message: `${path} cannot be read.`, errors: parsed.errors },
  );
}

/** The options of a render or a check by the operator's settings and the command's flags. */
function optionsOf(settings: Settings, flags: DataFlags, report: string | undefined) {
  return {
    ...renderOptionsOf(settings, report),
    failOn: failOnOf(settings.render.failOn, flags.failOn),
  };
}

export interface RenderFlags extends DataFlags {
  readonly output: string | undefined;
  /** browser.autoInstall or --auto-install: install a missing print browser without asking. */
  readonly autoInstall: boolean;
}

/** The data set name and the file of each --data, each name once. */
function dataFiles(flags: DataFlags): Map<string, string> {
  const files = new Map<string, string>();
  const hint = `Write --data <name>=<file>, once per data set. Run "${COMMAND} render --help" for the usage.`;
  for (const given of flags.data ?? []) {
    const [set, file] = assigned(given);
    if (set === "" || file === "") {
      throw usageError(`--data ${given} names no data set or no file.`, hint);
    }
    if (files.has(set)) throw usageError(`--data names the data set ${set} twice.`, hint);
    files.set(set, file);
  }
  return files;
}

/**
 * The content of each data set given with --data, read from under the root: each file within the
 * settings' limit of a data set, and all of them within the request's, before the engine reads any.
 */
async function readData(
  files: Map<string, string>,
  root: Root,
  settings: Settings,
): Promise<Map<string, Uint8Array>> {
  const contents = new Map<string, Uint8Array>();
  const { dataLimits, requestDataLimits } = settings;
  let total = 0;
  for (const [set, file] of files) {
    const { bytes } = dataLimits;
    const content = await within(readUnderRoot(root, file, bytes), "limits.data.bytes", bytes);
    total += content.byteLength;
    if (total > requestDataLimits.bytes) {
      throw fileError(
        "file-too-large",
        `The data files have more than ${String(requestDataLimits.bytes)} bytes together, the limit.`,
        raise("limits.data.totalBytes", requestDataLimits.bytes),
      );
    }
    contents.set(set, content);
  }
  return contents;
}

/** The root folder: the one given, else the request file's folder, else the current folder: a report's is the operator's. */
function rootOf(asked: Asked, flags: DataFlags): Promise<Root> {
  const beside = "report" in asked || asked.file === "-" ? "." : dirname(resolve(asked.file));
  return openRoot(flags.root ?? beside);
}

/**
 * Checks the request against the schemas, then reads its data sets and renders its blocks as
 * `render` does, without printing, and says so when it is valid, after its warnings. With --json it
 * answers as REST and MCP do, with the warnings in that one line.
 */
export async function validate(
  asked: Asked,
  flags: DataFlags,
  io: Io,
  settings: Settings,
): Promise<ExitCode> {
  const files = dataFiles(flags);
  // the logo render reads, before the request as there: a file render refuses fails here too,
  // and a cover counts it against the budget
  const logo = await readLogo(settings);
  const { request, report } = await readRequest(asked, flags, io, settings);
  const contents = await readData(files, await rootOf(asked, flags), settings);
  const options = { ...optionsOf(settings, flags, report), contents, ...(logo && { logo }) };
  const warnings = await checkRender(request, options);
  if (flags.json) {
    io.stdout.write(jsonLine(validity(warnings)));
    return EXIT_CODES.ok;
  }
  if (warnings.length > 0) flags.onWarnings(warnings);
  io.stdout.write(`${shownAs(asked)} is a valid render request.\n`);
  return EXIT_CODES.ok;
}

/**
 * The operator's logo from the file the branding setting `logo` names, read as the server reads it
 * and checked against the image limits the renders use; none without one.
 */
export function readLogo(settings: Settings): Promise<Picture | undefined> {
  return readBrandingLogo(settings.branding, { ...BLOCK_LIMITS, ...settings.blockLimits });
}

/**
 * Prints the request and writes the PDF, only once it is finished and checked, with the producer
 * and logo of the settings' branding, then says its warnings. A missing print browser is
 * installed first only with consent (browser.ts).
 */
export async function render(
  asked: Asked,
  flags: RenderFlags,
  io: Io,
  { settings, name }: { settings: Settings; name: string },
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
  const logo = await readLogo(settings);
  const { request, report } = await readRequest(asked, flags, io, settings);
  const root = await rootOf(asked, flags);
  const contents = await readData(files, root, settings);
  await ensureBrowser(io, {
    name,
    autoInstall: flags.autoInstall,
    canAsk: canAsk(io, "file" in asked ? asked.file : ""),
  });
  const engine = createChromiumEngine(chromiumOptionsOf(settings, warnTo(io.stderr)));
  let pdf: Uint8Array;
  let warnings: readonly RenderWarning[] = [];
  try {
    pdf = await renderPdf(request, {
      ...optionsOf(settings, flags, report),
      onWarnings: (found) => {
        warnings = found;
      },
      engine,
      mermaid: engine,
      contents,
      ...(logo === undefined ? {} : { logo }),
    });
  } finally {
    await engine.close();
  }
  await (output === undefined ? writeStream(io.stdout, pdf) : writeOutput(output, pdf));
  if (warnings.length > 0) flags.onWarnings(warnings);
  return EXIT_CODES.ok;
}
