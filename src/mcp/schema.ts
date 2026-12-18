// The tool get_schema: a schema a request is written against, whole or the part for one block
// type. The whole request schema with the report and token schemas is large, so the tools that
// take a request describe it briefly and a model asks here for what it needs (decision on #40).
import { buildSchemas } from "../engine/index.ts";
import type { Outcome } from "./service.ts";

/** The documents get_schema returns, by their name in the tool's input. */
export const SCHEMA_DOCUMENTS = {
  request: "request-1.json",
  report: "report-1.json",
  tokens: "tokens-1.json",
} as const satisfies Record<string, string>;

export type SchemaDocument = keyof typeof SCHEMA_DOCUMENTS;

/** A JSON object, as the schemas are. */
type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The block types of the report schema and the part of each, from its content block's allOf. */
function blockParts(report: Json): Map<string, Json> {
  const defs = isObject(report["$defs"]) ? report["$defs"] : {};
  const block = isObject(defs["contentBlock"]) ? defs["contentBlock"] : {};
  const parts = new Map<string, Json>();
  for (const entry of Array.isArray(block["allOf"]) ? block["allOf"] : []) {
    if (!isObject(entry) || !isObject(entry["if"]) || !isObject(entry["then"])) continue;
    const properties = isObject(entry["if"]["properties"]) ? entry["if"]["properties"] : {};
    const type = isObject(properties["type"]) ? properties["type"]["const"] : undefined;
    if (typeof type === "string") parts.set(type, entry["then"]);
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
  const schema = buildSchemas(base)[SCHEMA_DOCUMENTS[document]] as Json;
  if (block === undefined) return { value: { document, schema } };
  const parts = blockParts(buildSchemas(base)[SCHEMA_DOCUMENTS.report]);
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
