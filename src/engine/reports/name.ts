// The names of the reports on the server: `monthly-sla`, or `monitoring/monthly-sla` for one in the
// area `monitoring`, a folder in the folder of the reports.
import { TEMPLATE_NAME_PATTERN } from "../templates/catalogue.ts";
import { LIMITS } from "../schema/limits.ts";
import { namesReport } from "./stored.ts";

const PART = TEMPLATE_NAME_PATTERN.slice(1, -1);

/** A report's name, with its area or without. */
export const REPORT_NAME_PATTERN = `^${PART}(/${PART})?$`;

const NAME = new RegExp(TEMPLATE_NAME_PATTERN, "u");

/** Whether `part` can be the name of an area, or of a report in one. */
export const isNamePart = (part: string): boolean =>
  NAME.test(part) && part.length <= LIMITS.template;

/** The rule of isNamePart in words, as a problem says it. */
export const NAME_PART_RULE = `starts with a lower-case letter or a digit, then holds only those, -, _ and dots, at most ${String(LIMITS.template)} characters`;

/** The one name no report has: the versions of a report are a path below its own. */
const RESERVED = "versions";

/** Whether `name` can be a report's: its own, or its area's and its own. */
export function isReportName(name: string): boolean {
  const parts = name.split("/");
  return parts.length <= 2 && parts.every(isNamePart) && parts.at(-1) !== RESERVED;
}

/** The rule of a report's own name in words. */
export const REPORT_NAME_RULE = `${NAME_PART_RULE}. The name ${RESERVED} is reserved`;

/** The version of its report a request, not checked yet, asks for; undefined for the newest. */
export const versionNamed = (document: unknown): number | undefined =>
  namesReport(document) && Number.isInteger(document.reportVersion)
    ? document.reportVersion
    : undefined;

/** The report a request, not checked yet, names; undefined where that can be no report's name. */
export const reportNamed = (document: unknown): string | undefined =>
  namesReport(document) && isReportName(document.report) ? document.report : undefined;
