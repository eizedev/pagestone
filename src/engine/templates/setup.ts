// What runs inside a template worker: LiquidJS with templates from memory only, the prototypes
// frozen before the first render, and the output counted while it streams. The worker answers with
// the HTML or a code, a position and the name of a variable that was missing, never with a message
// or stack of LiquidJS, which can hold the source and a path. The host keeps that name only when
// it is a field of the contracts. worker.ts starts it; host.ts runs the worker and ends it at the
// limits.
import { parentPort, workerData } from "node:worker_threads";
import { Liquid } from "liquidjs";
import { TEMPLATE_FILTERS } from "./filters.ts";
import type { TemplateErrorCode, TemplateLimits, TemplatePosition } from "./limits.ts";
import { markUrls } from "./urls.ts";

/** What the host gives the worker, by structured clone. */
export interface WorkerJob {
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly limits: TemplateLimits;
  /** CSS for the end of the document's head, after the entry's own. */
  readonly css?: string;
  /** The stylesheets that follow `css`, in order: names of `files`, each rendered as the entry is. */
  readonly styles?: readonly string[];
  /** What stands for each picture in the output, by its name (pictures.ts). */
  readonly marks?: Readonly<Record<string, string>>;
}

/** What the worker answers. */
type WorkerAnswer =
  | { readonly html: string }
  | {
      readonly code: TemplateErrorCode;
      readonly position?: TemplatePosition;
      readonly variable?: string;
    };

/**
 * The engine for one render. `templates` is the only source of templates: LiquidJS then reads no
 * file, and include, render and layout find only these names. Partial names are literal text
 * (`dynamicPartials: false`), so no name comes from data. Pagestone's own filters (filters.ts)
 * join LiquidJS's.
 */
function createLiquid(job: WorkerJob): Liquid {
  const templates = Object.create(null) as Record<string, string>;
  for (const [name, source] of Object.entries(job.files)) templates[name] = source;
  const liquid = new Liquid({
    templates,
    relativeReference: false,
    dynamicPartials: false,
    ownPropertyOnly: true,
    strictFilters: true,
    outputEscape: "escape",
    strictVariables: true,
    lenientIf: true,
    parseLimit: job.limits.parseChars,
    renderLimit: job.limits.renderMs,
    memoryLimit: job.limits.memory,
  });
  for (const [name, filter] of Object.entries(TEMPLATE_FILTERS))
    liquid.registerFilter(name, filter);
  const { marks = {} } = job;
  liquid.registerFilter("picture", (name: unknown) => {
    const mark = typeof name === "string" && Object.hasOwn(marks, name) ? marks[name] : undefined;
    if (mark === undefined) throw new Error("no picture of this name");
    return mark;
  });
  return liquid;
}

interface LiquidLike {
  readonly name?: unknown;
  readonly message?: unknown;
  readonly originalError?: unknown;
  /** The variable LiquidJS did not find, with strictVariables. */
  readonly variableName?: unknown;
  /** Where it happened. The token of a variable has no file, only the text of one as its input. */
  readonly token?: {
    readonly file?: unknown;
    readonly input?: unknown;
    getPosition?: () => [number, number];
  };
}

/** The errors of a chain: LiquidJS wraps the error that caused it as `originalError`. */
function chain(error: unknown): LiquidLike[] {
  const errors: LiquidLike[] = [];
  let current: unknown = error;
  while (typeof current === "object" && current !== null && errors.length < 100) {
    errors.push(current);
    current = (current as LiquidLike).originalError;
  }
  return errors;
}

/** The file of the template a token is from: by its name, else by its text; `rendered` where neither tells. */
function fileOf(
  { file, input }: NonNullable<LiquidLike["token"]>,
  { files }: WorkerJob,
  rendered: string,
): string {
  if (typeof file === "string" && Object.hasOwn(files, file)) return file;
  if (files[rendered] === input) return rendered;
  return Object.keys(files).find((name) => files[name] === input) ?? rendered;
}

/** The innermost position of the chain, in a file of the template; `rendered` is the one that failed. */
function position(
  errors: LiquidLike[],
  job: WorkerJob,
  rendered: string,
): TemplatePosition | undefined {
  for (const error of errors.toReversed()) {
    const token = error.token;
    if (typeof token?.getPosition !== "function") continue;
    const [line, column] = token.getPosition();
    return { file: fileOf(token, job, rendered), line, column };
  }
  return undefined;
}

/** The code of an error from LiquidJS or the runtime. */
function codeOf(errors: LiquidLike[]): TemplateErrorCode {
  const messages = errors.map(({ message }) => (typeof message === "string" ? message : ""));
  // LiquidJS's own limits, and the longest string JavaScript can hold
  if (messages.some((message) => /limit exceeded$|^Invalid string length/.test(message))) {
    return "template-limit";
  }
  if (messages.some((message) => message.includes("call stack"))) return "template-memory";
  const names = errors.map(({ name }) => name);
  if (names.includes("TokenizationError") || names.includes("ParseError")) {
    return "template-syntax";
  }
  return "template-render";
}

/** Freezes the prototypes data and templates reach, so nothing can add to them. */
function freezePrototypes(): void {
  Object.freeze(Object.prototype);
  Object.freeze(Array.prototype);
}

/** The stylesheets of the job as the end of a head, or "" without any; `starts` gets the name of each. */
function headOf(
  liquid: Liquid,
  { css = "", styles = [], files, data, marks = {} }: WorkerJob,
  starts: (name: string) => void,
): string {
  const rendered = styles.map((name) => {
    starts(name);
    const text: unknown = liquid.renderSync(liquid.parse(files[name] ?? "", name), data);
    return markUrls(String(text), marks);
  });
  const all = [markUrls(css, marks), ...rendered].filter((text) => text !== "");
  return all.length === 0 ? "" : `<style>\n${all.join("\n")}\n</style>\n`;
}

/** `html` with `head` at the end of its head, or at its end where it closes none. */
function withHead(html: string, head: string): string {
  const at = head === "" ? -1 : html.search(/<\/head\s*>/i);
  return at === -1 ? html + head : html.slice(0, at) + head + html.slice(at);
}

/** Renders the job, counting the output's bytes as it streams; stops at the cap. */
function render(liquid: Liquid, job: WorkerJob, answer: (message: WorkerAnswer) => void): void {
  let bytes = 0;
  let done = false;
  let rendered = job.entry;
  const chunks: string[] = [];
  const finish = (message: WorkerAnswer) => {
    if (done) return;
    done = true;
    answer(message);
  };
  const fail = (error: unknown) => {
    const errors = chain(error);
    const where = position(errors, job, rendered);
    const variable = errors
      .map(({ variableName }) => variableName)
      .find((name) => name !== undefined);
    finish({
      code: codeOf(errors),
      ...(where !== undefined && { position: where }),
      ...(typeof variable === "string" && { variable }),
    });
  };
  let stream: NodeJS.ReadableStream;
  let head: string;
  try {
    head = headOf(liquid, job, (name) => {
      rendered = name;
    });
    rendered = job.entry;
    bytes = Buffer.byteLength(head, "utf8");
    stream = liquid.renderToNodeStream(
      liquid.parse(job.files[job.entry] ?? "", job.entry),
      job.data,
    );
  } catch (error) {
    fail(error);
    return;
  }
  stream.on("data", (chunk: string | Buffer) => {
    if (done) return;
    bytes += typeof chunk === "string" ? Buffer.byteLength(chunk, "utf8") : chunk.length;
    if (bytes > job.limits.outputBytes) finish({ code: "template-output" });
    else chunks.push(chunk.toString());
  });
  stream.on("error", fail);
  stream.on("end", () => {
    finish({ html: withHead(chunks.join(""), head) });
  });
}

/**
 * Runs the job of this worker and posts the answer. `extend` registers more on the engine before
 * the prototypes are frozen; the tests use it for a slow filter. Pagestone's own filters are
 * registered in createLiquid.
 */
export function runWorker(extend?: (liquid: Liquid) => void): void {
  const port = parentPort;
  if (port === null) throw new Error("setup.ts runs in a worker");
  const job = workerData as WorkerJob;
  const liquid = createLiquid(job);
  extend?.(liquid);
  freezePrototypes();
  render(liquid, job, (message) => {
    port.postMessage(message);
  });
}
