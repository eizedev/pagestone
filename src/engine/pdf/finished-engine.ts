// The one path every PDF leaves an engine by: the check and the metadata of finish/ wrapped around
// the engine that prints. Each engine's factory returns its engine wrapped in this, so the command
// line, the server and MCP get the check without calling it themselves.
import { DEFAULT_BRANDING } from "../branding.ts";
import { finishPdf } from "./finish/finish.ts";
import type { PdfEngine, PdfJob } from "./pdf-engine.ts";

/** `engine`, with every PDF it prints checked and given its metadata before it is returned. */
export function finished(engine: PdfEngine): PdfEngine {
  return {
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
}
