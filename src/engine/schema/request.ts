// The JSON Schema of a render request: the report and, optionally, the template, design tokens and
// data sets. The report and the tokens are whole documents of their own schemas, each with its own
// `schemaVersion`, so a report or a design kept in a file goes into a request as it is.
import { TEMPLATE_NAME_PATTERN } from "../templates/catalogue.ts";
import { DRAFT, object, schemaAddress, schemaVersion } from "./build.ts";
import { dataSet } from "./data.ts";
import { LIMITS } from "./limits.ts";
import { REPORT_FILE } from "./report.ts";
import { TOKENS_FILE } from "./tokens.ts";

const REQUEST_VERSION = 1;
export const REQUEST_FILE = "request-1.json";

/** The schema of a render request, without its absolute `$id`. */
export const requestSchema = {
  $schema: DRAFT,
  $id: REQUEST_FILE,
  title: `Pagestone render request, schema version ${String(REQUEST_VERSION)}`,
  ...object(
    "What a caller sends to get a PDF: the report and, optionally, the template, design tokens and the data sets its blocks show. The field names are public interface.",
    {
      $schema: schemaAddress(LIMITS.address),
      schemaVersion: schemaVersion(REQUEST_VERSION),
      report: { description: "The report, as the report schema describes it.", $ref: REPORT_FILE },
      template: {
        type: "string",
        description:
          "The name of one of the operator's templates. Default `report`. A name the operator does not offer fails the render.",
        pattern: TEMPLATE_NAME_PATTERN,
        maxLength: LIMITS.template,
      },
      tokens: {
        description: "Design tokens for this report, as the design token schema describes them.",
        $ref: TOKENS_FILE,
      },
      data: {
        type: "array",
        description: `The data sets the report's blocks show, each under its own name, at most ${String(LIMITS.dataSets)}.`,
        maxItems: LIMITS.dataSets,
        items: dataSet,
      },
    },
    ["schemaVersion", "report"],
  ),
} as const;
