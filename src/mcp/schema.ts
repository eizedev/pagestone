// The tool get_schema: a schema a request is written against, whole or the part for one block
// type. The whole request schema with the report and token schemas is large, so the tools that
// take a request describe it briefly and a model asks here for what it needs (decision on #40).
import { buildDescriptionSchema, buildSchemas } from "../engine/index.ts";
import type { Outcome } from "./service.ts";

/** The documents get_schema returns, by their name in the tool's input. */
export const SCHEMA_DOCUMENTS = {
  request: "request-1.json",
  report: "report-1.json",
  tokens: "tokens-1.json",
} as const satisfies Record<string, string>;

/** One of them, or on a server that takes uploads the description of a report to upload. */
export type SchemaDocument = keyof typeof SCHEMA_DOCUMENTS | "description";

/** A JSON object, as the schemas are. */
type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The value at `path` in `json`, through objects only, or an empty object. */
function at(json: Json, ...path: string[]): Json {
  let value: unknown = json;
  for (const key of path) value = isObject(value) ? value[key] : undefined;
  return isObject(value) ? value : {};
}

/**
 * The block types of the report schema and the part of each, from the allOf of a section's block:
 * every block a section takes, the layout blocks (cover, columns, pagebreak) with the content
 * blocks. A part that refers to the schema's definitions, as columns refers to the content block,
 * carries them, so it resolves on its own.
 */
function blockParts(report: Json): Map<string, Json> {
  const block = at(report, "properties", "sections", "items", "properties", "blocks", "items");
  const parts = new Map<string, Json>();
  for (const entry of Array.isArray(block["allOf"]) ? block["allOf"] : []) {
    if (!isObject(entry) || !isObject(entry["then"])) continue;
    const type = at(entry, "if", "properties", "type")["const"];
    if (typeof type !== "string") continue;
    const part = entry["then"];
    // every reference of the report schema points into its $defs
    const refers = JSON.stringify(part).includes('"$ref"');
    parts.set(type, refers ? { ...part, $defs: report["$defs"] } : part);
  }
  return parts;
}

/**
 * The schema `document` under the base `base`, or the part of the report schema for the block
 * type `block`; a problem for a block type the schema does not know, which lists those it does.
 */
export function schemaOf(
  base: string,
  document: SchemaDocument,
  block?: string,
): Outcome<{ readonly document: SchemaDocument; readonly block?: string; readonly schema: Json }> {
  const schemas = buildSchemas(base);
  const schema: Json =
    document === "description"
      ? { ...buildDescriptionSchema(base)["description-1.json"] }
      : { ...schemas[SCHEMA_DOCUMENTS[document]] };
  if (block === undefined) return { value: { document, schema } };
  const parts = blockParts(schemas[SCHEMA_DOCUMENTS.report]);
  const part = document === "report" ? parts.get(block) : undefined;
  if (part !== undefined) return { value: { document, block, schema: part } };
  return {
    problem: {
      code: "schema-block-unknown",
      detail:
        document === "report"
          ? "The report schema has no block type of that name."
          : "Only the report schema has block types.",
      hint: `Ask for document report with one of the block types: ${[...parts.keys()].join(", ")}.`,
    },
  };
}
