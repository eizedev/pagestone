// The limits of every SVG a report holds, with the reason for each: a chart's from ECharts, a
// diagram's from Mermaid and a drawing from the caller. They are checked in Node.js before
// Chromium sees the SVG. docs/concepts/svg.md explains each one; the print budget (../budget.ts)
// sums the drawing cost over a report.

/** The bounds of the parser and of the image an SVG becomes. */
export interface SvgLimits {
  /**
   * How deep elements may nest, the root counted. jsdom's time grows with the square of the
   * nesting, and the parse blocks Node.js. Mermaid's diagrams nest about six deep.
   */
  readonly depth: number;
  /** The most elements: a flowchart with 500 edges has about 3,000, the largest chart about 19,000. */
  readonly elements: number;
  /** The most attributes of one element: jsdom's time grows with their square. Mermaid writes under 20. */
  readonly attributes: number;
  /** The most attributes of all elements together: the cost of each element's attributes adds up. */
  readonly allAttributes: number;
  /**
   * The largest width or height of an image, in CSS pixels, and below its largest area: far beyond
   * any drawing that fits a page, which a template scales down to fit.
   */
  readonly size: number;
  readonly area: number;
  /** How deep references may lead through referenced elements; drawing programs use two or three. */
  readonly nesting: number;
  /**
   * The most drawing cost one SVG may have, in the unit below (DRAWING_COST). At this cost, a
   * drawing of only plain elements, or of 5,000 small filtered ones, took Chromium about 0.2 GB
   * to print on a laptop.
   */
  readonly cost: number;
}

export const SVG_LIMITS: SvgLimits = Object.freeze({
  depth: 64,
  elements: 50_000,
  attributes: 64,
  allAttributes: 100_000,
  size: 50_000,
  area: 100_000_000,
  nesting: 8,
  cost: 50_000,
});

/**
 * What drawing costs Chromium, in units of one plain element drawn once: the drawing cost. Each
 * element counts once for each time it is drawn, through every reference to it. What Chromium
 * draws as a picture of its own counts more: it keeps the picture's pixels while it prints and
 * writes them into the PDF, about ten times what a plain element takes for a small one. Its time
 * grows with its area instead, about 0.2 s for one as large as a page, which Pagestone cannot know
 * before printing: the job's time limit bounds that, while Chromium's memory stays level.
 * The weights come from laptop measurements; in the container, only the total was measured, for
 * the ceiling of limits.budget.drawingCost (settings/ceilings.ts).
 */
export const DRAWING_COST = Object.freeze({
  /** How many stops of a gradient count as one element: a few stops cost about what one element does. */
  stopsPerElement: 8,
  /**
   * How many numbers of an element's attributes, its path's data among them, or characters of
   * its text count as one element more: a path drawn many times draws all its segments each time.
   * Not measured: chosen so that elements as drawings have them, with a few dozen numbers or
   * characters, count as one. The entries of a dash array count the same, for each stroke that
   * takes it: there it is above what was measured, about one element for each 7,500 entries
   * Chromium reads. The dashes a dash array draws count apart (dashesPerElement).
   */
  partsPerElement: 500,
  /** Each filter primitive or CSS filter function, each time it applies. */
  filter: 10,
  /**
   * Each primitive that Chromium computes pixel by pixel, each time it applies: from 1 to over 6
   * seconds for a page, by its parameters, and a turbulence adds up to 30 MB to the PDF. At this
   * weight, a report holds ten of them.
   */
  costlyFilter: 10_000,
  /** Each mask, or CSS mask image, each time it applies. */
  mask: 10,
  /** Each fill or stroke with a pattern: up to 100 KB of PDF for a large one. */
  pattern: 100,
  /**
   * Each blend mode, each time it applies: a small blended element wrote about 90 times the PDF of
   * a plain one and took about four times the time, which a filter function's weight covers.
   */
  blend: 10,
  /**
   * How many dashes of a stroke count as one element: a dash took about the PDF of a plain element,
   * and a million dashes took Chromium about 0.2 to 0.3 GB and 1 s. So a million dashes, about the
   * most Chromium draws on one stroke, cost what one drawing may.
   */
  dashesPerElement: 20,
  /**
   * Each shadow or image on the root's CSS box, such as a `box-shadow` or a gradient in its
   * `background`: a blurred shadow the size of the page took 27 ms and 55 KB of PDF, a radial
   * gradient 6.5 ms and 30 KB, about what 500 plain elements take.
   */
  boxLayer: 500,
});
