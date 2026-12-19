// What runs inside a template worker: LiquidJS with templates from memory only, the prototypes
// frozen before the first render, and the output counted while it streams. The worker answers with
// the HTML or a code, a position and the name of a variable that was missing, never with a message
// or stack of LiquidJS, which can hold the source and a path. The host keeps that name only when
// it is a field of the contracts (host.ts). worker.ts starts it; host.ts runs the worker and ends it at the limits.
import { parentPort, workerData } from "node:worker_threads";
import { Liquid } from "liquidjs";
import { TEMPLATE_FILTERS } from "./filters.ts";
import type { TemplateErrorCode, TemplateLimits, TemplatePosition } from "./limits.ts";

/** What the host gives the worker, by structured clone. */
export interface WorkerJob {
  readonly files: Readonly<Record<string, string>>;
  readonly entry: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly limits: TemplateLimits;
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
  return liquid;
}

interface LiquidLike {
  readonly name?: unknown;
  readonly message?: unknown;
  readonly originalError?: unknown;
  /** The variable LiquidJS did not find, with strictVariables. */
  readonly variableName?: unknown;
  readonly token?: { readonly file?: unknown; getPosition?: () => [number, number] };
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

/** The innermost position of the chain, with the file only when it is one of the template's. */
function position(errors: LiquidLike[], job: WorkerJob): TemplatePosition | undefined {
  for (const error of errors.toReversed()) {
    const token = error.token;
    if (typeof token?.getPosition !== "function") continue;
    const [line, column] = token.getPosition();
    const file =
      typeof token.file === "string" && Object.hasOwn(job.files, token.file)
        ? token.file
        : job.entry;
    return { file, line, column };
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

/** Renders the job, counting the output's bytes as it streams; stops at the cap. */
function render(liquid: Liquid, job: WorkerJob, answer: (message: WorkerAnswer) => void): void {
  let bytes = 0;
  let done = false;
  const chunks: string[] = [];
  const finish = (message: WorkerAnswer) => {
    if (done) return;
    done = true;
    answer(message);
  };
  const fail = (error: unknown) => {
    const errors = chain(error);
    const where = position(errors, job);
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
  try {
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
    finish({ html: chunks.join("") });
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
