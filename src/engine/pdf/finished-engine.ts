// The one path every PDF leaves an engine by: the check and the metadata of finish/ wrapped around
// the engine that prints. Each engine's factory returns its engine wrapped in this, so the command
// line, the server and MCP get the check without calling it themselves. A wrapped engine carries a
// mark that copying its properties keeps, and a test fails for an engine factory exported from
// index.ts whose engine lacks it (test/engine/pdf/factories.test.ts).
import { DEFAULT_BRANDING } from "../branding.ts";
import { finishPdf } from "./finish/finish.ts";
import type { PdfEngine, PdfJob } from "./pdf-engine.ts";

/** The mark of a wrapped engine: a symbol no other module has, so nothing else can set it. */
const CHECKED = Symbol("checked");

/**
 * Whether `engine` came out of finished(), or is a copy of one with more methods.
 * @internal exported for the test of the engine factories
 */
export const isFinished = (engine: object): boolean => Object.hasOwn(engine, CHECKED);

/** `engine`, with every PDF it prints checked and given its metadata before it is returned. */
export function finished(engine: PdfEngine): PdfEngine {
  const checked: PdfEngine & { readonly [CHECKED]: true } = {
    // enumerable, so a factory that adds methods with a spread, as createChromiumEngine does, keeps it
    [CHECKED]: true,
    start: () => engine.start(),
    async print(html: string, job: PdfJob = {}): Promise<Uint8Array> {
      // the job starts now, before printing
      const date = job.date ?? new Date();
      if (Number.isNaN(date.getTime())) throw new RangeError("date must be a valid date");
      // the operator's producer, from the branding settings the render was given
      const producer = job.producer ?? DEFAULT_BRANDING.pdfProducer;
      if (producer.trim() === "") throw new RangeError("producer must not be empty");
      const { maxPages, signal } = job;
      const pdf = await engine.print(html, { signal, maxPages });
      const checked = await finishPdf(pdf, { title: job.title, producer, date }, { maxPages });
      // the check runs on the thread to its end: a job that aborted meanwhile still fails
      signal?.throwIfAborted();
      return checked;
    },
    close: () => engine.close(),
  };
  return checked;
}
