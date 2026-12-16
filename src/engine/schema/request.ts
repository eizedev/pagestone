// The JSON Schema of a render request: the report and, optionally, design tokens. Both are whole
// documents of their own schemas, each with its own `schemaVersion`, so a report or a design kept
// in a file goes into a request as it is.
import { DRAFT, object, schemaAddress, schemaVersion } from "./build.ts";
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
    "What a caller sends to get a PDF: the report and, optionally, design tokens. The field names are public interface.",
    {
      $schema: schemaAddress(LIMITS.address),
      schemaVersion: schemaVersion(REQUEST_VERSION),
      report: { description: "The report, as the report schema describes it.", $ref: REPORT_FILE },
      tokens: {
        description: "Design tokens for this report, as the design token schema describes them.",
        $ref: TOKENS_FILE,
      },
    },
    ["schemaVersion", "report"],
  ),
} as const;
