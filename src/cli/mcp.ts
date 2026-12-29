// `pagestone mcp`: the MCP server over stdio (docs/reference/mcp.md), for a client that starts it
// as a program, such as a desktop assistant. Standard output carries the protocol, so a PDF goes
// into a file in the folder --output names, and the result links it as a file:// address. Over
// stdio there are no jobs (decision on #40): a render runs while the call waits, within
// limits.jobTimeoutMs, one at a time, with one print browser for the whole connection.
import { randomBytes } from "node:crypto";
import { stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
  brokenProblems,
  checkRender,
  chromiumOptionsOf,
  createChromiumEngine,
  listReports,
  packageVersion,
  renderOptionsOf,
  renderPdf,
  type Branding,
  type ChromiumEngine,
  type RenderWarning,
  type Settings,
} from "../engine/index.ts";
import {
  checkRequest,
  ENVELOPE_BYTES,
  mcpServerOf,
  type McpService,
  type ToolProblem,
  type Validity,
  validity,
} from "../mcp/index.ts";
import { warnTo } from "./browser.ts";
import { readLogo, type Io } from "./commands.ts";
import { EXIT_CODES, problemOf, usageError, type ExitCode } from "./problems.ts";

/** The problem of a failed render as a tool result shows it, with hints for the model's user. */
function toolProblem(error: unknown, branding: Branding): ToolProblem {
  const { message, ...problem } = problemOf(error, branding, "caller").problem;
  return { ...problem, detail: message };
}

/** The folder --output names, as an absolute path; a usage error when it is no folder. */
async function outputFolder(output: string | undefined): Promise<string> {
  const usage = 'Give the folder for the PDFs with --output, such as "--output ./reports".';
  if (output === undefined) throw usageError("mcp needs --output.", usage);
  const folder = resolve(output);
  const found = await stat(folder).catch(() => undefined);
  if (found?.isDirectory() !== true) throw usageError("--output is not a folder.", usage);
  return folder;
}

/** A request checked as `pagestone validate` checks it: the data and the blocks too, without the browser. */
async function checkNow(
  request: unknown,
  signal: AbortSignal,
  settings: Settings,
): Promise<{ value: Validity } | { problem: ToolProblem }> {
  const checked = checkRequest(request, settings);
  if ("problem" in checked) return checked;
  try {
    // the logo as a render has it: a file it refuses fails here too, and a cover counts it
    const logo = await readLogo(settings);
    const options = { ...renderOptionsOf(settings, checked.report), contents: new Map(), signal };
    const warnings = await checkRender(checked.value, { ...options, ...(logo && { logo }) });
    return { value: validity(warnings) };
  } catch (error) {
    return { problem: toolProblem(error, settings.branding) };
  }
}

/** The tools' service over stdio: checks, and renders into `folder`, one render at a time. */
function stdioService(
  folder: string,
  { settings, stderr }: { settings: Settings; stderr: NodeJS.WritableStream },
): { service: McpService; close: () => Promise<void> } {
  let engine: ChromiumEngine | undefined;
  let turn: Promise<unknown> = Promise.resolve();
  const renderNow = async (request: unknown, signal: AbortSignal) => {
    const checked = checkRequest(request, settings);
    if ("problem" in checked) return checked;
    try {
      const logo = await readLogo(settings);
      engine ??= createChromiumEngine(chromiumOptionsOf(settings, warnTo(stderr)));
      let warnings: readonly RenderWarning[] = [];
      const pdf = await renderPdf(checked.value, {
        ...renderOptionsOf(settings, checked.report),
        onWarnings: (found) => {
          warnings = found;
        },
        engine,
        mermaid: engine,
        contents: new Map(),
        signal,
        ...(logo === undefined ? {} : { logo }),
      });
      // a name of its own, never one from the request; wx never replaces a file
      const name = `report-${randomBytes(8).toString("hex")}.pdf`;
      const path = join(folder, name);
      await writeFile(path, pdf, { flag: "wx" });
      const stored = { uri: pathToFileURL(path).href, name, bytes: pdf.byteLength };
      return { value: warnings.length === 0 ? stored : { ...stored, warnings } };
    } catch (error) {
      return { problem: toolProblem(error, settings.branding) };
    }
  };
  const service: McpService = {
    validate: (request, signal) => checkNow(request, signal, settings),
    render: (request, signal) => {
      const rendered = turn.then(() => renderNow(request, signal));
      turn = rendered.catch(() => undefined);
      return rendered;
    },
    reports: () => listReports(settings.reports.stored),
    // over stdio a problem has no HTTP fields
    refused: (problem) => problem,
  };
  return { service, close: () => engine?.close() ?? Promise.resolve() };
}

/** Serves MCP on the streams of `io` until the client closes standard input. */
export async function serveMcp(
  output: string | undefined,
  io: Io,
  settings: Settings,
): Promise<ExitCode> {
  const folder = await outputFolder(output);
  const warn = warnTo(io.stderr);
  for (const { source, message } of brokenProblems(settings.reports.broken)) {
    warn(`${source}: ${message}`);
  }
  const { service, close } = stdioService(folder, { settings, stderr: io.stderr });
  const input = Readable.from(io.stdin);
  const ended = new Promise((done) => input.once("close", done));
  // the SDK writes to a Writable; a test's stream need not be one
  const out = new Writable({
    write: (chunk: Buffer, _encoding, done) => io.stdout.write(chunk, done),
  });
  const transport = new StdioServerTransport(input, out, {
    maxBufferSize: settings.requestBytes + ENVELOPE_BYTES,
  });
  const server = mcpServerOf(service, {
    title: settings.branding.name,
    version: packageVersion(),
    schemaBase: settings.branding.schemaBaseUrl,
  });
  const handle = serveStdio(() => server, { transport });
  await ended;
  await handle.close();
  await close();
  return EXIT_CODES.ok;
}
