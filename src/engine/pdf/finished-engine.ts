// The one path every PDF leaves an engine by: the check and the metadata of finish/ wrapped around
// the engine that prints. Each engine's factory returns its engine wrapped in this, so the command
// line, the server and MCP get the check without calling it themselves.
import { finishPdf } from "./finish/finish.ts";
import type { PdfEngine, PdfJob } from "./pdf-engine.ts";

/** The name a PDF names as its producer unless the operator sets another (decision 0002, #25). */
const DEFAULT_PRODUCER = "Pagestone";

export interface FinishOptions {
  /** The producer written into every PDF's metadata. Default "Pagestone". */
  producer?: string | undefined;
}

/** `engine`, with every PDF it prints checked and given its metadata before it is returned. */
export function finished(engine: PdfEngine, options: FinishOptions = {}): PdfEngine {
  const producer = options.producer ?? DEFAULT_PRODUCER;
  if (producer.trim() === "") throw new RangeError("producer must not be empty");
  return {
    start: () => engine.start(),
    async print(html: string, job: PdfJob = {}): Promise<Uint8Array> {
      // the job starts now, before printing
      const date = job.date ?? new Date();
      if (Number.isNaN(date.getTime())) throw new RangeError("date must be a valid date");
      const { maxPages, signal } = job;
      const pdf = await engine.print(html, { signal, maxPages });
      const checked = await finishPdf(pdf, { title: job.title, producer, date }, { maxPages });
      // the check runs on the thread to its end: a job that aborted meanwhile still fails
      signal?.throwIfAborted();
      return checked;
    },
    close: () => engine.close(),
  };
}
