// The PDF engine prints a finished HTML document to PDF. Chromium is the one built-in engine
// (chromium/); another one, such as a Gotenberg adapter (#55), implements the same interface.

/** What went wrong in a PDF engine. */
export type PdfEngineErrorCode =
  /** The browser did not start, for example because it is not installed. */
  | "launch"
  /** The browser would run without its sandbox or with a background service on. */
  | "unsafe"
  /** The document tried to leave the print page, for example with a meta refresh. */
  | "navigation"
  /** The page or the browser crashed during the job. */
  | "crash"
  /** The engine was closed. */
  | "closed";

/** An error of a PDF engine, with a code callers can react to. */
export class PdfEngineError extends Error {
  readonly code: PdfEngineErrorCode;

  constructor(code: PdfEngineErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PdfEngineError";
    this.code = code;
  }
}

/** Prints HTML documents to PDF. One engine serves many jobs, also at the same time. */
export interface PdfEngine {
  /**
   * Starts the engine and checks it. A service calls it before it accepts requests, so it refuses
   * to start when the check fails. `print` starts the engine too, if nobody did.
   */
  start(): Promise<void>;
  /**
   * Prints one whole HTML document. The page size and margins come from the document's CSS
   * (`@page`). The document must bring everything it shows: the engine loads nothing.
   */
  print(html: string): Promise<Uint8Array>;
  /** Ends every job and the browser. The engine cannot be started again. */
  close(): Promise<void>;
}
