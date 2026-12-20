// The PDF engine prints a finished HTML document to PDF. Chromium is the one built-in engine
// (chromium/); another one, such as a Gotenberg adapter (#55), implements the same interface. Its
// factory returns the engine wrapped in finished() (finished-engine.ts), the check of every PDF:
// test/engine/pdf/factories.test.ts fails for an engine factory exported from index.ts that does not.

/** What went wrong in a PDF engine. */
export type PdfEngineErrorCode =
  /** The browser this version needs is not installed: missing, or only an older build is there. */
  | "browser-missing"
  /** The browser is installed, but did not start. */
  | "browser-launch"
  /** The browser did not start because the host does not let it set up its sandbox. */
  | "browser-sandbox"
  /** The browser would run without its sandbox or with a background service on. */
  | "browser-unsafe"
  /** The document tried to leave the print page, for example with a meta refresh. */
  | "print-navigation"
  /** The document holds markup the print page refuses, such as a declarative shadow root. */
  | "print-markup"
  /** The document took longer than its limit to load in the print page. */
  | "print-timeout"
  /** The page or the browser crashed during the job, or the print failed. */
  | "print-crash"
  /** The finished PDF holds something the check refuses, such as JavaScript or an attachment. */
  | "pdf-refused"
  /** The finished PDF cannot be read: it is malformed, encrypted or over a limit of the check. */
  | "pdf-unreadable"
  /** The engine was closed. */
  | "print-closed";

/**
 * An error of a PDF engine, with a code callers can react to, and the docs page of its fix where
 * this error knows a more precise one than its code (errors.ts links it).
 */
export class PdfEngineError extends Error {
  readonly code: PdfEngineErrorCode;
  /** The docs page of the fix, below the docs base, such as `reference/cli/#libraries-on-linux`. */
  readonly docsPage: string | undefined;

  constructor(
    code: PdfEngineErrorCode,
    message: string,
    options?: ErrorOptions & { docsPage?: string },
  ) {
    super(message, options);
    this.name = "PdfEngineError";
    this.code = code;
    this.docsPage = options?.docsPage;
  }
}

/** What a job says about its PDF, written into its metadata, how long it may be and when it ends. */
export interface PdfJob {
  /** The report's title. Without one, the PDF takes the title of the document's `<title>`. */
  title?: string;
  /** When the job started: the PDF's creation and modification date, in UTC. Default: now. */
  date?: Date;
  /**
   * The producer in the PDF's metadata: the operator's branding setting pdfProducer (branding.ts).
   * Default: the default branding's.
   */
  producer?: string | undefined;
  /**
   * Ends the job when it aborts, such as at the job's time limit (job.ts): the engine stops what
   * the job started, such as its browser context, and then rejects with the signal's reason. Every
   * engine must keep this: the job waits for the engine, so one that ignores the signal holds the
   * job past its time limit.
   */
  signal?: AbortSignal | undefined;
  /**
   * The most pages the PDF may have: the print budget's `pages` (budget.ts). A PDF with more fails
   * with a ReportTooLargeError in the check that finished-engine.ts wraps around an engine; every
   * engine's factory returns its engine wrapped in it. An engine that can stop early prints no more
   * than one page past the limit, as the Chromium engine does.
   */
  maxPages?: number | undefined;
}

/**
 * Prints HTML documents to PDF. One engine serves many jobs, also at the same time. It sets no
 * time limit on a job and no limit on parallel jobs: the caller does, with the job's signal from
 * the time limit around the whole render (job.ts) and a limit on parallel jobs (#33).
 */
export interface PdfEngine {
  /**
   * Starts the engine and checks it. A service calls it before it accepts requests, so it refuses
   * to start when the check fails. `print` starts the engine too, if nobody did.
   */
  start(): Promise<void>;
  /**
   * Prints one whole HTML document. The page size and margins come from the document's CSS
   * (`@page`). The document must bring everything it shows: the engine loads nothing. Every PDF
   * passes the check of finish/ before it is returned, with its metadata set from `job`.
   */
  print(html: string, job?: PdfJob): Promise<Uint8Array>;
  /** Closes the browser; jobs still running fail with "print-closed". The engine cannot start again. */
  close(): Promise<void>;
}
