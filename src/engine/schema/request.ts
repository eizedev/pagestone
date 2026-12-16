// The JSON Schema of a render request: the report and, optionally, design tokens. Both are whole
// documents of their own schemas, each with its own `schemaVersion`, so a report or a design kept
// in a file goes into a request as it is.
import type { FromSchema } from "json-schema-to-ts";
import type { TokenGroup } from "../tokens/dtcg.ts";
import { DRAFT, object, schemaAddress, schemaVersion } from "./build.ts";
import { LIMITS } from "./limits.ts";
import { REPORT_FILE, reportSchema } from "./report.ts";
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

/**
 * A render request. json-schema-to-ts follows the report's `$ref`; the token tree is TokenGroup,
 * because a schema written out level by level has no type it can read.
 */
export type RenderRequest = Omit<
  FromSchema<typeof requestSchema, { references: [typeof reportSchema] }>,
  "tokens"
> & { tokens?: TokenDocument };

/** A design token document. */
export interface TokenDocument {
  $schema?: string;
  schemaVersion: 1;
  tokens: TokenGroup;
}
