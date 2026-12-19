// Small builders for the JSON Schemas. Each keeps the literal types of what it is given, so a test
// can derive the TypeScript type of a document from its schema (test/engine/schema-types.test.ts).

/** The JSON Schema draft every schema follows. */
export const DRAFT = "https://json-schema.org/draft/2020-12/schema";

/** An object with exactly these properties, `required` of them, and a description. */
export function object<
  const P extends Record<string, unknown>,
  const R extends readonly (keyof P & string)[],
>(description: string, properties: P, required: R) {
  return {
    type: "object",
    description,
    additionalProperties: false,
    properties,
    required,
  } as const;
}

/** A string of at most `maxLength` characters. */
export function text<const D extends string, const N extends number>(description: D, maxLength: N) {
  return { type: "string", description, maxLength } as const;
}

/** A true or false setting. */
export function flag<const D extends string>(description: D) {
  return { type: "boolean", description } as const;
}

/** The `schemaVersion` of a document: one number for each version of its schema. */
export function schemaVersion<const V extends number>(version: V) {
  return {
    description: `The version of this schema the document follows. Always ${String(version)} for this schema.`,
    const: version,
  } as const;
}

/** The optional `$schema` of a document, so an editor finds the schema. Pagestone ignores it. */
export function schemaAddress<const N extends number>(maxLength: N) {
  return {
    type: "string",
    description:
      "The address of this schema, for editors that check a file as it is written. A render ignores it.",
    maxLength,
  } as const;
}

/** The `type` of a block, and its description. */
export function blockType<const T extends string>(type: T) {
  return { description: "The kind of block.", const: type } as const;
}
