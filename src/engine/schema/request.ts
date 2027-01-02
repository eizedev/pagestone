// The JSON Schema of a render request: the report and, optionally, its named values, the template,
// data sets and locale settings. The report is a whole document of its own schema, with its own
// `schemaVersion`, so a report kept in a file goes into a request as it is.
import { REPORT_NAME_PATTERN } from "../reports/name.ts";
import { TEMPLATE_NAME_PATTERN } from "../templates/catalogue.ts";
import { DRAFT, object, schemaAddress, schemaVersion, text } from "./build.ts";
import { dataSet } from "./data.ts";
import { LIMITS } from "./limits.ts";
import { REPORT_FILE } from "./report.ts";
import { TOKENS_FILE } from "./tokens.ts";
import { givenValues } from "./values.ts";
import { FAIL_ON } from "../warnings.ts";

const REQUEST_VERSION = 1;
export const REQUEST_FILE = "request-1.json";

const TAG = "A BCP 47 language tag, such as de-CH, without extensions";

// the fields of LocaleSettings (locale/resolve.ts); validation checks each value beyond the schema
const locale = object(
  "The locale of this report, per aspect. Each aspect not set here comes from the operator's settings, then the default en-US and UTC.",
  {
    tag: text(`${TAG}, for every aspect.`, LIMITS.languageTag),
    language: text(
      `${TAG}, for the text the report does not hold itself, such as labels, and the document's language.`,
      LIMITS.languageTag,
    ),
    numbers: text(`${TAG}, for numbers, percentages and amounts.`, LIMITS.languageTag),
    dates: text(`${TAG}, for dates and times.`, LIMITS.languageTag),
    timeZone: text(
      "The IANA time zone instants are shown in, such as Europe/Zurich, or an offset such as +01:00.",
      LIMITS.timeZone,
    ),
  },
  [],
);

const reportName = {
  type: "string",
  description:
    "The name of a report the server has, such as monthly-sla, or monitoring/monthly-sla for one in the area monitoring: each part has lower-case letters, digits, -, _ and dots, starting with a letter or a digit.",
  pattern: REPORT_NAME_PATTERN,
  maxLength: LIMITS.reportName,
} as const;

/** The name of a template, for the field `description` says. */
export const templateName = (description: string) =>
  ({
    type: "string",
    description,
    pattern: TEMPLATE_NAME_PATTERN,
    maxLength: LIMITS.template,
  }) as const;

/** A template as content: later fields of a template's folder can join these two. */
const sentTemplate = object(
  "A template for this print alone: what it holds lies over the template it extends. Nothing of it stays on the server.",
  {
    extends: templateName(
      "The name of the template it builds on, one of the operator's. Without it, the one that would print without this field: that of the report on the server, or else the operator's default template. A name only, never a path.",
    ),
    design: {
      description:
        "Its design tokens, the document a template's file design.json holds. Each takes the place of the one below.",
      $ref: TOKENS_FILE,
    },
  },
  [],
);

/** The schema of a render request, without its absolute `$id`. */
export const requestSchema = {
  $schema: DRAFT,
  $id: REQUEST_FILE,
  title: `Render request, schema version ${String(REQUEST_VERSION)}`,
  ...object(
    "What a caller sends to get a PDF: the report and, optionally, the values it declares, the template, the data sets its blocks show and the locale. The field names are public interface.",
    {
      $schema: schemaAddress(LIMITS.address),
      schemaVersion: schemaVersion(REQUEST_VERSION),
      report: {
        description:
          "The report, as the report schema describes it, or the name of a report the server has. With a name, the request also gives values, template, data and failOn only: everything else comes from the server's description.",
        type: ["object", "string"],
        anyOf: [reportName, { $ref: REPORT_FILE }],
      },
      reportVersion: {
        type: "integer",
        description:
          "Prints this version of an uploaded report instead of its newest. Only with the name of a report.",
        minimum: 1,
      },
      values: givenValues,
      template: {
        description:
          "The name of one of the operator's templates, or a template of your own for this print alone, as an object with `extends` and `design`. Without it, the operator's default template prints: `report`, unless the operator set another. With the name of a report the server has, it takes the place of that report's template. A name the operator does not offer fails the render.",
        type: ["object", "string"],
        anyOf: [templateName("The name of one of the operator's templates."), sentTemplate],
      },
      data: {
        type: "array",
        description: `The data sets the report's blocks show, each under its own name, at most ${String(LIMITS.dataSets)}.`,
        maxItems: LIMITS.dataSets,
        items: dataSet,
      },
      locale,
      failOn: {
        type: "string",
        description:
          "The level this render fails from: `warning` fails it on any warning, with no PDF. It can only make the operator's setting render.failOn stricter, never looser. Default: the operator's setting, which is `critical` unless set.",
        enum: [...FAIL_ON],
      },
    },
    ["schemaVersion", "report"],
  ),
} as const;
