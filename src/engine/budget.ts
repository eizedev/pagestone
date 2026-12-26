// The print budget of one report: what the whole report may print, counted over all its blocks
// together, so a job fits the memory an operator gives it. The print step's memory grows with the
// cells and pages of the whole report, not of one table, so a limit per block alone lets many
// blocks add up past any memory. The limits of each block (blocks/limits.ts, text/limits.ts) stay
// as a second guard. A report over its budget fails before Chromium is touched, with the one error
// below. Only the page count needs the browser: before it, the rows of tables count towards the
// least pages they fill, and the cap holds again while printing (pdf/). Nothing is
// cut: Pagestone never prints part of a report as if it were all. docs/concepts/limits.md explains
// each limit with its source. renderPdf takes them in its options, filled from the operator's
// settings (settings/settings.ts).
import { limitsWith } from "./util/limits.ts";

export interface PrintBudget {
  /**
   * The most cells the report prints in tables, pivots and text, headers and total rows included.
   * Measured in a container: the renderer grew by about 21 KB per printed cell, so 20,000 cells
   * take about 0.4 GiB.
   */
  readonly printedCells: number;
  /**
   * The most elements of all text blocks together, as the sanitiser parses each block's HTML
   * before it cleans it; the rows and cells of their tables count as printed cells instead.
   * Chromium's memory to lay out many short paragraphs follows their elements: 16,000 of them grew
   * it by about 265 MiB on a laptop, and a block of 3,840 already printed more than 100 pages
   * (docs/reference/operations.md#limit-costs). Long paragraphs count by their bytes
   * (totalTextBytes).
   */
  readonly totalTextElements: number;
  /**
   * The most UTF-8 bytes of the sanitised HTML of all text blocks together, the text Chromium lays
   * out. Long paragraphs have few elements but still cost memory by their bytes: on a laptop,
   * Chromium grew by about 70 to 100 MiB per MiB of such text, and 64 blocks of a single paragraph
   * each took it to about 1.3 GiB. At the default of 100 pages, dense prose holds less than 1 MiB of
   * HTML, so 2 MiB leave room for twice that, at about 150 to 170 MiB between the measured points
   * (docs/reference/operations.md#limit-costs).
   */
  readonly totalTextBytes: number;
  /**
   * The most UTF-8 bytes of text all other blocks print together, their markup left out
   * (blocks/render.ts): a cell counts once as a printed cell, however long its text is. On a laptop,
   * 100 pages held at most 0.5 MiB of such text in the default design and 1.9 MiB in 5 pt type, in
   * Latin, Cyrillic and Chinese alike, so at the default pages 2 MiB refuse no report in type of
   * 5 pt or more. 2 MiB took Chromium to about 0.6 GiB in one column and 1.4 GiB in ten
   * (docs/reference/operations.md#limit-costs).
   */
  readonly totalOtherTextBytes: number;
  /**
   * The most pages the report prints. Measured in the same container: the renderer grew by about
   * 4.3 MiB per page, so 100 pages take about 0.4 GiB. At 25,000 cells a table of five columns laid
   * out 132 pages, one of ten columns 120, so a narrow table meets the page limit first
   * (docs/reference/operations.md#limit-costs). The two limits measure much the same memory, and are
   * not added up.
   * Tables count towards it before printing (PageRoom): 20,000 rows of one column laid out 527
   * pages before the cap refused them, where the rows alone fill at least 486.
   */
  readonly pages: number;
  /**
   * The most images the report places; each image has its size limits besides. The default was
   * not measured; its ceiling was (settings/ceilings.ts).
   */
  readonly images: number;
  /**
   * The most pixels of all images the report places, width times height of each, read from each
   * file's header before anything decodes it (blocks/image/raster.ts). Chromium decodes an image to
   * four bytes per pixel, so the count of images alone does not bound its memory. 50 million
   * pixels, two pictures at the limit of one image (BLOCK_LIMITS.imagePixels), grew a container by
   * about 380 MiB, and 100 million by little more (docs/reference/operations.md#limit-costs).
   */
  readonly totalImagePixels: number;
  /**
   * The most bytes of all PNG and JPEG images together, each image's file; an SVG block's bytes
   * count against `totalSvgBytes` instead. The document carries the images as text, and Node.js and
   * Chromium hold that text several times on its way to the print, so the bytes cost memory that
   * the pixels do not bound. In a container, 16 MiB of pictures that do not compress grew it by
   * about 655 MiB, and by about 30 to 40 MiB for each MiB past 8 MiB
   * (docs/reference/operations.md#limit-costs).
   */
  readonly totalImageBytes: number;
  /** The most diagrams the report draws: 20 Mermaid diagrams took 155 to 195 MiB in a container. */
  readonly diagrams: number;
  /**
   * The most charts the report draws: 20 charts took 50 to 90 MiB in a container. Each chart has
   * its own limits besides (charts/limits.ts), and ECharts lays each out in one call no timeout
   * stops, so the count bounds that time too.
   */
  readonly charts: number;
  /**
   * The most values all charts draw together (charts/spec.ts), counted before ECharts draws each.
   * ECharts lays a chart out in one call that no timeout stops, and the SVG check then reads its
   * SVG; both take time that grows with the values. In the capacity measurement, a heatmap at its
   * own limit of 10,000 values took about 2.3 s on 1 CPU and added about 240 MiB, so the default
   * allows about one such chart, or the same values spread over several.
   */
  readonly chartValues: number;
  /**
   * The most drawing cost of all SVG blocks together, in the unit of svg/limits.ts: an element
   * drawn once, more for a filter, a mask or a pattern. One drawing at its own limit of 50,000
   * took Chromium about 0.2 GB to print on a laptop, so two such fit the slot of a job. In the
   * container, 8 drawings of a cost of about 49,000 each took 1507 MiB in all, the container's own
   * memory included (settings/ceilings.ts).
   */
  readonly drawingCost: number;
  /**
   * The most UTF-8 bytes of all SVG blocks and of every diagram's drawn SVG together,
   * each counted before it is parsed. The check of a drawing blocks Node.js, and its time grows
   * with the bytes, not with the drawing cost: on a laptop, the slowest drawings measured took
   * about 0.7 s per MiB, some of them at a drawing cost of 1,600. So 4 MiB, two drawings at the
   * limit of one (BLOCK_LIMITS.svgBytes), take about 3 s.
   */
  readonly totalSvgBytes: number;
}

export const PRINT_BUDGET: PrintBudget = Object.freeze({
  printedCells: 20_000,
  totalTextElements: 20_000,
  totalTextBytes: 2 * 1024 * 1024,
  totalOtherTextBytes: 2 * 1024 * 1024,
  pages: 100,
  images: 20,
  totalImagePixels: 50_000_000,
  totalImageBytes: 16 * 1024 * 1024,
  diagrams: 20,
  charts: 20,
  chartValues: 10_000,
  drawingCost: 100_000,
  totalSvgBytes: 4 * 1024 * 1024,
});

/** A limit of the budget, by its name: the setting an operator raises. */
export type BudgetSetting = keyof PrintBudget;

/** The limits counted before printing; `pages` is known only from the print itself, and estimated. */
export type CountedSetting = Exclude<BudgetSetting, "pages">;

/** What each limit counts, for the message. */
const COUNTS: Record<BudgetSetting, string> = {
  printedCells: "printed cells",
  totalTextElements: "text elements",
  totalTextBytes: "bytes of text in text blocks",
  totalOtherTextBytes: "bytes of text outside text blocks",
  pages: "pages",
  images: "images",
  totalImagePixels: "image pixels",
  totalImageBytes: "image bytes",
  diagrams: "diagrams",
  charts: "charts",
  chartValues: "chart values",
  drawingCost: "units of drawing cost",
  totalSvgBytes: "bytes of SVG",
};

/**
 * A report over its print budget. It names the setting, its limit and what was counted when the
 * count went over: at least that many, since counting stops at the first block over the limit, and
 * printing at the first page over it. The message holds no value from the request.
 */
export class ReportTooLargeError extends Error {
  readonly code = "report-too-large";
  readonly setting: BudgetSetting;
  readonly limit: number;
  readonly counted: number;
  /**
   * The block where the count went over, as a JSON Pointer into the report (renderDocument, or
   * renderDiagramBlock for a diagram's SVG, puts the block's place in front), or "" when the
   * report as a whole is over, as with its pages.
   */
  path: string;

  constructor(setting: BudgetSetting, limit: number, counted: number, path = "") {
    super(
      `The report has at least ${String(counted)} ${COUNTS[setting]}, more than its limit of ` +
        `${String(limit)} (limits.budget.${setting}).`,
    );
    this.name = "ReportTooLargeError";
    this.setting = setting;
    this.limit = limit;
    this.counted = counted;
    this.path = path;
  }
}

/**
 * The budget with `given` over the defaults. Throws a RangeError for a setting it does not know,
 * so a misspelt one does not leave the default in place unseen, and for a limit that is no whole
 * number of at least 0: a limit of 0 forbids what it counts.
 */
export function printBudget(given: Partial<PrintBudget> = {}): PrintBudget {
  return limitsWith(PRINT_BUDGET, given, { min: 0, what: "setting" });
}

/**
 * The one counting seam of a report. Every block that prints something the budget limits counts it
 * here, before it builds its HTML: a table and a pivot their cells (table/print.ts), a text block
 * its elements, bytes and the cells of its tables (text/text-block.ts), a block that places an image, a
 * diagram or a chart one of those (blocks/render.ts names each block type's count, so a new type cannot
 * leave it out), and an image block its pixels and bytes, an SVG block its bytes before the check
 * and its drawing cost once the check has weighed it (blocks/image/image.ts). A diagram counts
 * its drawn SVG's bytes before the check too (diagram/diagram-block.ts), and a chart its values
 * before ECharts draws it (charts/echarts/renderer.ts). The text of every other block counts in one
 * place, once its HTML is made (blocks/render.ts).
 */
export interface BudgetCounter {
  /** Counts `amount` against the limit; throws ReportTooLargeError once the total is over it. */
  count(setting: CountedSetting, amount: number): void;
  /** How many more fit under the limit, for a block that bounds its own work with it. */
  room(setting: CountedSetting): number;
  /** Throws the ReportTooLargeError of a block that needs more than `room` gave it. */
  over(setting: CountedSetting): never;
  /**
   * Counts table rows that print text towards the least pages the report fills, with the page room
   * the counter was made with; throws ReportTooLargeError for `pages` once those are over the limit.
   * `smaller` is how much smaller than the body's their text prints, in points.
   */
  rows(count: number, smaller?: number): void;
  /** The same counter for blocks on another page, such as a turned section's. */
  onPage(page: PageRoom | undefined): BudgetCounter;
}

/**
 * The room a page gives the rows of a table, in points: the height inside its margins, and the
 * least height of a row that prints a line of text in the body's size. A template sets it when its
 * CSS prints a row no lower than the design and the size of the table's text say
 * (templates/page-room.ts). Rows never share the height of a page, so their heights together fill at
 * least that many pages, whatever else the report prints.
 */
export interface PageRoom {
  readonly height: number;
  readonly row: number;
  /**
   * The least height of a line for each point of its text's size, rounded as `row` is: a row of
   * smaller text is lower by it, and still higher than nothing at any size of the body.
   */
  readonly lineHeight: number;
}

/**
 * A counter for a block beside others, in a column: its rows share their height with the blocks
 * in the other columns, so they count towards no pages.
 */
export const besideOthers = (counter: BudgetCounter): BudgetCounter => ({
  ...counter,
  rows: () => undefined,
});

/**
 * A fresh counter for one report. Without a page room, rows count towards no pages, and only the
 * print counts them.
 */
export function budgetCounter(budget: PrintBudget, page?: PageRoom): BudgetCounter {
  const counted: Record<CountedSetting, number> = {
    printedCells: 0,
    totalTextElements: 0,
    totalTextBytes: 0,
    totalOtherTextBytes: 0,
    images: 0,
    totalImagePixels: 0,
    totalImageBytes: 0,
    diagrams: 0,
    charts: 0,
    chartValues: 0,
    drawingCost: 0,
    totalSvgBytes: 0,
  };
  const room = (setting: CountedSetting) => Math.max(0, budget[setting] - counted[setting]);
  // the pages the rows fill so far, a part of a page too
  let filled = 0;
  const on = (page: PageRoom | undefined): BudgetCounter => ({
    count(setting, amount) {
      counted[setting] += amount;
      if (counted[setting] > budget[setting]) {
        throw new ReportTooLargeError(setting, budget[setting], counted[setting]);
      }
    },
    room,
    over(setting) {
      throw new ReportTooLargeError(setting, budget[setting], budget[setting] + 1);
    },
    rows(count, smaller = 0) {
      if (page === undefined) return;
      filled += (count * (page.row - smaller * page.lineHeight)) / page.height;
      // rounded down: what is left of the last page may be filled by rows it does not know
      const pages = Math.floor(filled);
      if (pages > budget.pages) throw new ReportTooLargeError("pages", budget.pages, pages);
    },
    onPage: on,
  });
  return on(page);
}
