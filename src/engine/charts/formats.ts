// How a chart shows numbers and dates: through the one formatter module (../locale/format.ts), in
// the request's locale per aspect. A chart never formats a value itself and never lets ECharts do
// it: ECharts would use its own number style and the machine's time zone.
import type { WallTime } from "../data/table.ts";
import {
  numberFormat,
  wallTimeFormat,
  type DateFormatSpec,
  type NumberFormatSpec,
} from "../locale/format.ts";
import type { ResolvedLocale } from "../locale/resolve.ts";
import type { Category } from "./spec.ts";

/** The formats a chart shows its values with, each a function from a value to text. */
export interface ChartFormats {
  /** Values: the value axis, value labels, the gauge's value and scale, the heatmap's scale. */
  readonly number: (value: number) => string;
  /** A value axis or a heatmap's scale: the number format with exactly `digits` fraction digits. */
  readonly axis: (digits: number) => (value: number) => string;
  /** Categories that are dates. */
  readonly date: (value: WallTime) => string;
  /** A pie slice's share of the whole, in percent, with one fraction digit. */
  readonly share: (percent: number) => string;
}

/** The formats of a chart; a LocaleError for a format the formatter module cannot use. */
export function chartFormats(
  locale: ResolvedLocale,
  values?: NumberFormatSpec,
  dates?: DateFormatSpec,
): ChartFormats {
  return {
    number: numberFormat(locale, values),
    axis: (digits) => numberFormat(locale, values, { fractionDigits: digits }),
    date: wallTimeFormat(locale, dates),
    share: numberFormat(locale, { style: "percent", digits: 1 }),
  };
}

/**
 * What tells two categories apart, whatever they print as: a text, or a date by its instant, so
 * two hours that a date-only format prints alike stay two.
 */
export const categoryKey = (category: Category): string =>
  typeof category === "string" ? `text:${category}` : `date:${String(category.ms)}`;

/** A category as the text its axis shows. */
export function categoryText(category: Category, formats: ChartFormats): string {
  return typeof category === "string" ? category : formats.date(category);
}
