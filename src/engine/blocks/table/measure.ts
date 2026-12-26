// How wide the text of a printed table is, in figures: the width of a regular "0" of the body font,
// measured in Inter's own widths (fonts/metrics.ts). Every block that prints a table measures its
// columns here, so a column gets the room its text prints in: headers in bold, numbers in the body
// in tabular figures (blocks.css), and a count of characters misjudges both (#447, #559).
import { textWidth } from "../../fonts/metrics.ts";

/**
 * A tabular figure of Inter in ems, its hyphen and minus sign too: 6.14pt at 9.5pt in bold,
 * measured in Chromium, and a little less in regular. A proportional "0" is 0.63 em, a hyphen 0.47
 * (#447).
 */
const TABULAR_FIGURE_EM = 0.646;

/** Figures, a hyphen and a minus sign: what prints at the tabular width in a number cell. */
const TABULAR = /[\p{Nd}\-−]/gu;

/** The width of a regular "0" in ems: the unit of every width here. */
export const FIGURE_EM = textWidth("0", 1, "regular");

/** How a cell prints: a header or a total in bold, a number in tabular figures. */
interface CellStyle {
  readonly bold: boolean;
  readonly tabular: boolean;
}

/** How many figures wide a text prints on one line. */
function figures(text: string, style: CellStyle): number {
  const weight = style.bold ? "bold" : "regular";
  const tabular = style.tabular ? (text.match(TABULAR) ?? []).length : 0;
  const rest = style.tabular ? text.replace(TABULAR, "") : text;
  return (textWidth(rest, 1, weight) + tabular * TABULAR_FIGURE_EM) / FIGURE_EM;
}

/**
 * The room a column's text needs, in figures: `most` to print its longest text on one line,
 * `least` to print it without breaking a word, a number or a date. Printed tables share out the
 * width between the two (widths.ts).
 */
export interface ColumnNeed {
  readonly least: number;
  readonly most: number;
  /** What its longest text that may not wrap needs, a number or a date; 0 in a column of text. */
  readonly whole: number;
}

/** What a column without any text needs. */
export const NO_NEED: ColumnNeed = Object.freeze({ least: 0, most: 0, whole: 0 });

/** A text of a column, how it prints, and whether it may wrap between its words. */
export interface MeasuredText extends CellStyle {
  readonly text: string;
  /**
   * Whether the text may wrap: plain text and headers, not a number or a date in the body. It
   * wraps at its spaces and after a hyphen, so a header such as "2026-01" may print on two lines
   * in a crowded table before the numbers under it would.
   */
  readonly wraps: boolean;
  /** Its font size as a multiple of the body's, the size a figure is measured at; 1 without it. */
  readonly scale?: number;
}

/** What one text needs: on one line, and its longest piece when it may wrap. */
export function textNeed({ text, wraps, scale = 1, ...style }: MeasuredText): ColumnNeed {
  const most = figures(text, style) * scale;
  if (!wraps) return { least: most, most, whole: most };
  // a loop, not a spread into Math.max: a cell may hold more words than a call takes arguments
  let least = 0;
  for (const word of text.split(/\s+|(?<=-)/u)) least = Math.max(least, figures(word, style));
  return { least: least * scale, most, whole: 0 };
}

/** What a column needs for all of these: the most of each. */
export const widestNeed = (needs: Iterable<ColumnNeed>): ColumnNeed => {
  let { least, most, whole } = NO_NEED;
  for (const need of needs) {
    least = Math.max(least, need.least);
    most = Math.max(most, need.most);
    whole = Math.max(whole, need.whole);
  }
  return { least, most, whole };
};
