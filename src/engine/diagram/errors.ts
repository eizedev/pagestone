// The error of a diagram block. Its message names the block's place and what went wrong, never the
// diagram's text: Mermaid's own messages quote the source, and an error may go into a log.
import { tokenPath } from "../tokens/drawing.ts";

/** What went wrong with a diagram block. */
export type DiagramErrorCode =
  /** The source is over `sourceBytes`. */
  | "diagram-source-too-large"
  /** The diagram has more edges than `edges`. */
  | "diagram-too-many-edges"
  /** Drawing took longer than `timeMs`. */
  | "diagram-timeout"
  /** The SVG is over `outputBytes`. */
  | "diagram-output-too-large"
  /** Mermaid cannot read the source: a syntax error or an unknown kind of diagram. */
  | "diagram-syntax"
  /** The SVG holds markup a report does not take, such as a link, a script or HTML. */
  | "diagram-content"
  /** The page that drew the diagram crashed or navigated away; the cause holds the engine's error. */
  | "diagram-aborted";

/** Where a diagram error happened, and the limit or line it is about. */
export interface DiagramErrorDetails {
  /** The block's place in the report as a JSON Pointer, such as `/sections/0/blocks/2`. */
  readonly path?: string;
  /** The limit that was broken, for the codes that name one. */
  readonly limit?: number;
  /** The line of the source Mermaid stopped at, when it says so. */
  readonly line?: number;
}

/** A diagram block that cannot be drawn. The job fails with it; nothing of the block is printed. */
export class DiagramError extends Error {
  readonly code: DiagramErrorCode;
  readonly path: string;
  readonly limit: number | undefined;
  readonly line: number | undefined;
  readonly #details: DiagramErrorDetails;

  constructor(code: DiagramErrorCode, details: DiagramErrorDetails = {}, options?: ErrorOptions) {
    const path = details.path ?? "";
    const where = path === "" ? "" : ` at ${path}`;
    const what =
      details.limit !== undefined
        ? `: the limit is ${String(details.limit)}`
        : details.line !== undefined
          ? `: line ${String(details.line)}`
          : "";
    super(`${code}${where}${what}`, options);
    this.name = "DiagramError";
    this.code = code;
    this.path = path;
    this.limit = details.limit;
    this.line = details.line;
    this.#details = details;
  }

  /** The same error at the place of a block. */
  at(path: string): DiagramError {
    return new DiagramError(this.code, { ...this.#details, path }, { cause: this.cause });
  }
}

/**
 * A design token a diagram cannot use (diagram-design), as a chart refuses it (chart-design). Its
 * path is the token's place in its design, such as `/tokens/color/surface/subtle`, or "" for the design
 * as a whole; a render puts the design's place in the request in front where the request sent the token.
 */
export class DiagramDesignError extends Error {
  readonly code = "diagram-design";
  path: string;

  constructor(message: string, token?: string) {
    super(message);
    this.name = "DiagramDesignError";
    this.path = tokenPath(token);
  }
}
