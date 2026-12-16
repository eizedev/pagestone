// The JSON Schemas published for callers, each under its file name and an `$id` from a base URL.
// The server serves them with the operator's branding setting schemaBaseUrl (branding.ts, #39). They refer to each other by file
// name, so validation finds them in this set and never fetches one (decision 0002).
import { DEFAULT_SCHEMA_BASE } from "../branding.ts";
import { REPORT_FILE, reportSchema } from "./report.ts";
import { REQUEST_FILE, requestSchema } from "./request.ts";
import { TOKENS_FILE, tokensSchema } from "./tokens.ts";

export { DEFAULT_SCHEMA_BASE };

export type SchemaFile = typeof REPORT_FILE | typeof REQUEST_FILE | typeof TOKENS_FILE;

/** Every schema by its file name, with its file name as its `$id`. */
export const SCHEMAS: Readonly<Record<SchemaFile, object>> = {
  [REPORT_FILE]: reportSchema,
  [REQUEST_FILE]: requestSchema,
  [TOKENS_FILE]: tokensSchema,
};

/**
 * Every schema by its file name, with an `$id` of `base` and the file name. `base` is an absolute
 * URL that ends with `/`. Each call returns new objects, so a validator may mark them as its own.
 */
export function buildSchemas(
  base: string = DEFAULT_SCHEMA_BASE,
): Record<SchemaFile, { $id: string }> {
  if (!URL.canParse(base) || !base.endsWith("/")) {
    throw new Error("The schema base must be an absolute URL that ends with /");
  }
  const entries = Object.entries(SCHEMAS).map(([file, schema]) => [
    file,
    { ...structuredClone(schema), $id: new URL(file, base).href },
  ]);
  return Object.fromEntries(entries) as Record<SchemaFile, { $id: string }>;
}
