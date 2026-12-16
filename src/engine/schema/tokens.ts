// The JSON Schema of a design token document: `schemaVersion` and a DTCG token tree. The values
// come from the value schemas in ../tokens/values.ts. A schema cannot follow a group's `$type` or
// an alias to its target; ../tokens/check.ts does that after the schema passed.
import {
  aliasValue,
  INHERITED_NAMES,
  NAME_PATTERN,
  TOKEN_TYPES,
  TYPED_VALUES,
} from "../tokens/values.ts";
import { DRAFT, schemaAddress, schemaVersion, text } from "./build.ts";
import { LIMITS } from "./limits.ts";

const TOKENS_VERSION = 1;
export const TOKENS_FILE = "tokens-1.json";

const ref = (name: string) => ({ $ref: `#/$defs/${name}` });

const VALUE = `The value: a colour, a length of at most ${String(LIMITS.dimension)} pt either way, a font name or names, a number from ${String(-LIMITS.number)} to ${String(LIMITS.number)}, or an alias such as \`{color.accent}\`.`;

/**
 * A value of one type, or an alias. A text in braces is read as an alias and anything else as the
 * type, so an error names what the type needs, not the form of an alias.
 */
const typedOrAlias = (type: string) => ({
  if: { type: "string", pattern: "^\\{" },
  then: ref("alias"),
  else: ref(type),
});

/**
 * The DTCG properties Pagestone accepts and ignores, on a token and on a group: a note, the data of
 * other tools and a deprecation, so a design exported from a design tool passes as it is.
 */
const IGNORED = {
  $description: ref("note"),
  $extensions: {
    type: "object",
    maxProperties: LIMITS.tokensPerGroup,
    propertyNames: { maxLength: LIMITS.name },
    description:
      "Data of other tools, by their name, such as `com.example.tool`. Pagestone ignores it.",
  },
  $deprecated: {
    description:
      "Whether the token or group is deprecated: `true`, or a text that says what to use instead. Pagestone ignores it.",
    anyOf: [
      { type: "boolean" },
      text("Why it is deprecated, or what to use instead.", LIMITS.description),
    ],
  },
};

const token = {
  type: "object",
  description: "A token: a `$value`, with its `$type` or the type of its group or alias target.",
  additionalProperties: false,
  required: ["$value"],
  properties: {
    $type: ref("type"),
    $value: { description: VALUE },
    ...IGNORED,
  },
  // a token with a $type takes a value of that type or an alias; one without takes any value,
  // and check.ts compares it with the type of its group or alias target
  if: { required: ["$type"] },
  then: {
    allOf: TOKEN_TYPES.map((type) => ({
      if: { properties: { $type: { const: type } } },
      then: { properties: { $value: { description: VALUE, ...typedOrAlias(type) } } },
    })),
  },
  else: {
    properties: {
      $value: { description: VALUE, anyOf: [...TOKEN_TYPES.map(ref), ref("alias")] },
    },
  },
};

/**
 * The group at each level, and what each of its names holds: a token (it has a `$value`) or the
 * group one level down. The levels are written out, so a schema validator never descends deeper
 * than LIMITS.tokenDepth, however deep a document nests.
 */
function groups() {
  const defs: Record<string, unknown> = {};
  for (let level = 1; level <= LIMITS.tokenDepth; level++) {
    const inside =
      level < LIMITS.tokenDepth
        ? {
            if: { type: "object", required: ["$value"] },
            then: ref("token"),
            else: ref(`group${String(level + 1)}`),
          }
        : ref("token");
    defs[`group${String(level)}`] = {
      type: "object",
      description: `A group of tokens and groups, level ${String(level)} of at most ${String(LIMITS.tokenDepth)}.`,
      additionalProperties: false,
      maxProperties: LIMITS.tokensPerGroup,
      propertyNames: ref("name"),
      properties: { $type: ref("type"), ...IGNORED },
      patternProperties: { [NAME_PATTERN]: inside },
    };
  }
  return defs;
}

/** The schema of a design token document, with its file name as its `$id`. */
export const tokensSchema: object = {
  $schema: DRAFT,
  $id: TOKENS_FILE,
  title: `Pagestone design tokens, schema version ${String(TOKENS_VERSION)}`,
  description:
    "Design tokens in the DTCG format, with pt and mm as units: the colours, fonts, sizes and distances of a PDF. The field names are public interface.",
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "tokens"],
  properties: {
    $schema: schemaAddress(LIMITS.address),
    schemaVersion: schemaVersion(TOKENS_VERSION),
    tokens: { description: "The token tree: tokens and groups by name.", ...ref("group1") },
  },
  $defs: {
    name: {
      description: `A token or group name: letters, digits, \`_\` and \`-\`, at most ${String(LIMITS.name)} characters, and none that every object has, such as \`constructor\` or \`toString\`. A group also takes \`$type\`, \`$description\`, \`$extensions\` and \`$deprecated\`.`,
      maxLength: LIMITS.name,
      // the group's own $ keys, or a name
      pattern: `^(\\$type|\\$description|\\$extensions|\\$deprecated|${NAME_PATTERN.slice(1, -1)})$`,
      not: { enum: INHERITED_NAMES },
    },
    type: {
      description: `The type of the token's value: ${TOKEN_TYPES.join(", ")}. A group's \`$type\` is the type of the tokens inside it that name none.`,
      enum: TOKEN_TYPES,
    },
    note: text("A note for people; Pagestone ignores it.", LIMITS.description),
    ...TYPED_VALUES,
    alias: aliasValue,
    token,
    ...groups(),
  },
};
