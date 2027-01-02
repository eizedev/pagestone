// Fills a report's named values into its description, once the locale is known: each text gets its
// values as they print, a key figure and a target their numbers as they were sent. A text block with several texts
// keeps the one its value picks. Its source stays as written, and its values go in after it is parsed
// and sanitised (text/fill.ts), so no value is read as Markdown or HTML. The filled report is checked against the schema again: its limits count what
// prints. A report that declares no values is given back as it is.
import { PRINT_BUDGET, ReportTooLargeError, type PrintBudget } from "../budget.ts";
import { parseDateOrTime } from "../data/values.ts";
import { parseDecimal } from "../decimal/decimal.ts";
import { numberFormat, wallTimeFormat } from "../locale/format.ts";
import type { ResolvedLocale } from "../locale/resolve.ts";
import type { SchemaError } from "../schema/errors.ts";
import { LIMITS } from "../schema/limits.ts";
import type { GivenValue, NamedValue, RenderRequest } from "../schema/types.ts";
import { validateReport } from "../schema/validate.ts";
import { CEILINGS } from "../settings/ceilings.ts";
import { declaresValues } from "./check.ts";
import { placeholderName, replacePlaceholders } from "./placeholders.ts";
import { inReport, type Fill } from "./texts.ts";

/** A named value of one render. */
export interface FilledValue {
  /** As it prints in a text: a number or a date in its declared format and the report's locale. */
  readonly shown: string;
  /** As the request gave it. */
  readonly given: GivenValue;
  readonly declared: NamedValue;
}

/** The named values of a render, by name. */
export type FilledValues = ReadonlyMap<string, FilledValue>;

/** A report that no longer passes its schema once its values are filled in, such as a title too long. */
export class FilledReportError extends Error {
  readonly code = "request-invalid";
  readonly errors: readonly SchemaError[];

  constructor(errors: readonly SchemaError[]) {
    super("The report is not valid once its values are filled in.");
    this.name = "FilledReportError";
    this.errors = errors;
  }
}

/** The most UTF-16 units any text but a text block may have, two for each character. */
const LONGEST = 2 * Math.max(LIMITS.title, CEILINGS["limits.chart.labelLength"].max);

/** A value as a text prints it; it passed the check of its type (check.ts). */
function shownAs(declared: NamedValue, given: GivenValue, locale: ResolvedLocale): string {
  if (declared.type === "number") {
    const decimal = typeof given === "string" ? parseDecimal(given) : given;
    if (decimal !== undefined) return numberFormat(locale, declared.number)(decimal);
  }
  if (declared.type === "date") {
    const wall = parseDateOrTime(String(given), locale.timeZone);
    if (wall !== undefined) return wallTimeFormat(locale, declared.date)(wall);
  }
  return String(given);
}

/**
 * What goes into each place of the report. The texts that take values may have `most` characters
 * together: one long value can stand in very many of them. Over it, a ReportTooLargeError.
 */
function fillWith(values: FilledValues, most: number): Fill {
  let taken = 0;
  const text = (source: string, at: string) => {
    const filled = replacePlaceholders(source, (name) => values.get(name)?.shown, LONGEST);
    if (filled === source) return source;
    taken += filled.length;
    if (taken > most) throw new ReportTooLargeError("totalOtherTextBytes", most, taken, at);
    return filled;
  };
  const whole = (source: unknown) => values.get(placeholderName(source) ?? "");
  return {
    text,
    figure: (value) => {
      const found = whole(value);
      return found === undefined
        ? { value }
        : { value: found.given, number: found.declared.number };
    },
    formatted: (source, at) => whole(source)?.given ?? text(source, at),
    content: (source) => {
      if (typeof source === "string") return source;
      const picked = String(values.get(source.value)?.given);
      // the check of the request (check.ts) made sure that there is one
      return (Object.hasOwn(source.texts, picked) ? source.texts[picked] : undefined) ?? source;
    },
  };
}

/** A request with its values filled in, and what its text blocks still need. */
export interface FilledRequest {
  readonly request: RenderRequest;
  readonly values?: FilledValues;
}

/**
 * `request`, which passed validateRequest, with the values of its report filled in. Throws a
 * FilledReportError when a filled text is over its limit, or empty where it may not be, and a
 * ReportTooLargeError when these texts together are over the print budget's `totalOtherTextBytes`,
 * before the report is checked again.
 */
export function fillRequest(
  request: RenderRequest,
  locale: ResolvedLocale,
  budget: PrintBudget = PRINT_BUDGET,
): FilledRequest {
  const { report } = request;
  if (!declaresValues(report)) return { request };
  const given = request.values ?? {};
  const values = new Map(
    (report.values ?? []).map((declared) => {
      const value = given[declared.name] ?? "";
      return [
        declared.name,
        { declared, given: value, shown: shownAs(declared, value, locale) },
      ] as const;
    }),
  );
  const checked = validateReport(inReport(report, fillWith(values, budget.totalOtherTextBytes)));
  if (checked.valid) return { request: { ...request, report: checked.value }, values };
  throw new FilledReportError(
    checked.errors.map((found) => ({ ...found, path: `/report${found.path}` })),
  );
}
