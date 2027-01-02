// Runs one template render in a fresh worker and ends the worker at its limits: its heap, a hard
// timeout, the output cap and an abort from the caller. A fresh worker per render means no render
// sees what an earlier one left behind. The data reaches the worker only by structured clone.
import { Worker } from "node:worker_threads";
import { checkTimeout } from "../job.ts";
import { TEMPLATE_FIELDS, type Template, type TemplateField } from "./catalogue.ts";
import {
  TemplateError,
  type TemplateErrorCode,
  type TemplateErrorOptions,
  type TemplatePosition,
} from "./limits.ts";
import type { WorkerJob } from "./setup.ts";

// Node.js runs the .ts sources as they are; the package holds the compiled .js beside this file
const EXTENSION = import.meta.url.endsWith(".ts") ? ".ts" : ".js";
const WORKER = new URL(`./worker${EXTENSION}`, import.meta.url);

/** Pagestone's own text for each code the worker or the host reports. */
const MESSAGES: Record<
  Exclude<TemplateErrorCode, "template-unknown" | "template-broken">,
  string
> = {
  "template-contract": "The template expects a field this render does not have.",
  "template-syntax": "The template is no valid Liquid, or names a filter that does not exist.",
  "template-render":
    "The template failed while rendering, for example on a variable, a partial or a picture that does not exist.",
  "template-limit": "The template went past a limit of the template engine.",
  "template-memory": "The template ran out of memory.",
  "template-timeout": "The template took longer than its time limit.",
  "template-output": "The template's HTML is larger than its limit.",
  "template-crash": "The template's worker ended without a result.",
};

/** The TemplateError of a code. */
export function templateError(
  code: Exclude<TemplateErrorCode, "template-unknown" | "template-broken">,
  position?: TemplatePosition,
  options?: TemplateErrorOptions,
): TemplateError {
  return new TemplateError(code, MESSAGES[code], position, options);
}

/** A position from the worker, kept only in its shape. */
function positionOf(value: unknown): TemplatePosition | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { file, line, column } = value as Record<string, unknown>;
  return typeof file === "string" && Number.isSafeInteger(line) && Number.isSafeInteger(column)
    ? { file, line: line as number, column: column as number }
    : undefined;
}

/** A missing variable from the worker, kept only when it is a field of the contracts. */
function fieldOf(value: unknown): TemplateField | undefined {
  return TEMPLATE_FIELDS.find((field) => field === value);
}

/** The worker's answer, read as untrusted: a template must not be able to forge another shape. */
function settle(answer: unknown): string | TemplateError {
  if (typeof answer === "object" && answer !== null) {
    if (Object.hasOwn(answer, "html") && typeof (answer as { html: unknown }).html === "string") {
      return (answer as { html: string }).html;
    }
    const { code, position, variable } = answer as Record<string, unknown>;
    if (typeof code === "string" && Object.hasOwn(MESSAGES, code)) {
      const field = fieldOf(variable);
      return templateError(code as keyof typeof MESSAGES, positionOf(position), { field });
    }
  }
  return templateError("template-crash");
}

/** What of a worker's job the template gives: its files and stylesheets, its pictures as `marks`. */
export const jobOf = (
  { files, entry, styles = {} }: Template,
  marks: Readonly<Record<string, string>>,
): Pick<WorkerJob, "files" | "entry" | "styles" | "marks"> => ({
  files: { ...files, ...styles },
  entry,
  styles: Object.keys(styles),
  marks,
});

export interface RunOptions {
  /**
   * Ends the render when it aborts; the promise rejects with the signal's reason once the worker
   * has ended.
   */
  readonly signal?: AbortSignal | undefined;
  /** The worker's entry. Only the tests set it, to a worker with a filter of their own. */
  readonly worker?: URL;
}

/**
 * How many times the output cap the heap must be. A render holds its data, the output's chunks,
 * the joined output and its copy for the host: about four times the output at most, and twice
 * that in memory when the text has a character beyond Latin-1. Measured: 62 MiB of such text
 * rendered with a heap of 384 MiB. The rest is room, so a large page stays far below the heap
 * limit, and the limit ends only what grows without end, such as a template that includes itself.
 */
const HEAP_PER_OUTPUT = 6;

/** Throws when a job's limits cannot hold or its entry is not one of its files. */
function checkJob({ limits, files, entry }: WorkerJob): void {
  if (limits.heapMiB * 2 ** 20 < HEAP_PER_OUTPUT * limits.outputBytes) {
    throw new RangeError(`heapMiB must be at least ${String(HEAP_PER_OUTPUT)} times outputBytes`);
  }
  checkTimeout("timeoutMs", limits.timeoutMs);
  if (!Object.hasOwn(files, entry)) throw new TypeError("The entry is not a file of the template.");
}

/**
 * The HTML of one render, or a TemplateError when it fails or meets a limit. The promise settles
 * only once the worker has ended, so no worker of a render outlives it. Throws a RangeError
 * when the heap is too small for the output cap (HEAP_PER_OUTPUT) or the timeout is out of range,
 * and a TypeError when the entry is not a file of the job.
 */
export function runTemplate(job: WorkerJob, options: RunOptions = {}): Promise<string> {
  checkJob(job);
  const { signal } = options;
  if (signal?.aborted) return Promise.reject(signal.reason as Error);
  return new Promise((resolve, reject) => {
    const worker = new Worker(options.worker ?? WORKER, {
      workerData: job,
      resourceLimits: { maxOldGenerationSizeMb: job.limits.heapMiB },
      // the worker gets no environment variables of the process
      env: {},
    });
    let settled = false;
    const end = (result: string | TemplateError | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      // terminate() stops the worker's script at once, also one in an endless loop
      const done = () => {
        if (typeof result === "string") resolve(result);
        else reject(result);
      };
      worker.terminate().then(done, done);
    };
    const onAbort = () => {
      end(signal?.reason as Error);
    };
    const timer = setTimeout(() => {
      end(templateError("template-timeout"));
    }, job.limits.timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    worker.on("message", (answer: unknown) => {
      end(settle(answer));
    });
    worker.on("error", (error: Error & { code?: unknown }) => {
      const memory = error.code === "ERR_WORKER_OUT_OF_MEMORY";
      end(
        templateError(memory ? "template-memory" : "template-crash", undefined, { cause: error }),
      );
    });
    worker.on("exit", (exitCode: number) => {
      end(
        templateError("template-crash", undefined, {
          cause: new Error(`exit code ${String(exitCode)}`),
        }),
      );
    });
  });
}
