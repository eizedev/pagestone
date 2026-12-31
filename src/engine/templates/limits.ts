// The limits of one template render, with the reason for each, and the error a render fails with.
// LiquidJS's own limits end most runaway templates with a clear error, but not all: an include of
// itself, a slow filter and output marked `raw` get past them. So a template renders in a worker
// that a memory limit, a hard timeout and an output cap end (docs/concepts/templates.md). They are
// fixed in this version: no setting changes them, and every render, of a built-in template or an
// operator's own, uses them.
//
// The values come from measuring the built-in template on a laptop: a report with 500 sections of
// 1,000 text blocks (45 MB of HTML, past what a report's value limit allows) rendered in about
// 1 s with a heap of 300 MB, and, with the output cap raised for the measurement, four tables of
// 32 MiB each, the most a table block makes, in 0.1 s with 280 MB.
import type { TemplateField } from "./catalogue.ts";

/** The limits one template render is checked against. */
export interface TemplateLimits {
  /**
   * The most characters of template source LiquidJS parses for one render (its `parseLimit`). A
   * template is a page of markup: the built-in one has about 2,000 characters.
   */
  readonly parseChars: number;
  /**
   * The most milliseconds LiquidJS renders before it stops itself (its `renderLimit`), checked
   * between the parts of a template. The largest report measured took a fifth of it.
   */
  readonly renderMs: number;
  /**
   * What LiquidJS's filters and loops may allocate, in characters and items (its `memoryLimit`).
   * The largest report measured stayed under it; text placed with `raw` does not count.
   */
  readonly memory: number;
  /**
   * The heap of the worker, in MiB. It holds the data, the parsed template and the output, and
   * ends a template that recurses into itself.
   */
  readonly heapMiB: number;
  /**
   * The most milliseconds a render may take, from starting the worker to its result. Above
   * `renderMs`, so it ends what LiquidJS does not check, such as one slow filter.
   */
  readonly timeoutMs: number;
  /**
   * The most UTF-8 bytes of HTML a render may produce, counted while it renders. Two of the largest
   * tables fit; Chromium takes seconds to print each.
   */
  readonly outputBytes: number;
}

export const TEMPLATE_LIMITS: TemplateLimits = Object.freeze({
  parseChars: 1_000_000,
  renderMs: 5_000,
  memory: 50_000_000,
  heapMiB: 512,
  timeoutMs: 10_000,
  outputBytes: 64 * 1024 * 1024,
});

/** Why a template render failed. Each code becomes a Problem Details type in the REST API later. */
export type TemplateErrorCode =
  /** The request names a template the operator does not offer. */
  | "template-unknown"
  /** The request names a template of the operator's that has a problem. */
  | "template-broken"
  /** The template expects a field the render does not have. */
  | "template-contract"
  /** The template's source is no valid Liquid, or names a filter that does not exist. */
  | "template-syntax"
  /** Rendering failed, for example on a variable or a partial that does not exist. */
  | "template-render"
  /** LiquidJS stopped at `parseChars`, `renderMs` or `memory`. */
  | "template-limit"
  /** The worker ran out of its heap, `heapMiB`. */
  | "template-memory"
  /** The render took longer than `timeoutMs`. */
  | "template-timeout"
  /** The HTML grew past `outputBytes`. */
  | "template-output"
  /** The worker ended without a result. */
  | "template-crash";

/** Where in a template a render failed: the file of the template and the line and column. */
export interface TemplatePosition {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

/** What a TemplateError knows besides its code and position, with the error's own options. */
export interface TemplateErrorOptions extends ErrorOptions {
  /**
   * The field of the contracts (TEMPLATE_FIELDS) whose variable the template used and the render
   * did not have. A field's name is no text of the template, so a problem may name it.
   */
  readonly field?: TemplateField | undefined;
}

/** The position as a problem says it, after the message: ` (page.liquid, line 3, column 4)`. */
export function positionText(position: TemplatePosition | undefined): string {
  return position === undefined
    ? ""
    : ` (${position.file}, line ${String(position.line)}, column ${String(position.column)})`;
}

/**
 * A template render that failed. The message is Pagestone's own text with the code's meaning and,
 * where known, the template file and position. It holds no value from the data, no text of
 * LiquidJS and no path of the machine; a missing field's name is kept apart, as `field`. A crash
 * of the worker keeps the worker's error as `cause`, for the operator's log; it never goes into an
 * answer.
 */
export class TemplateError extends Error {
  readonly code: TemplateErrorCode;
  readonly position: TemplatePosition | undefined;
  readonly field: TemplateField | undefined;

  constructor(
    code: TemplateErrorCode,
    message: string,
    position?: TemplatePosition,
    options?: TemplateErrorOptions,
  ) {
    super(message + positionText(position), options);
    this.name = "TemplateError";
    this.code = code;
    this.position = position;
    this.field = options?.field;
  }
}
