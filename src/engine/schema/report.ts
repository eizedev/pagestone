// The JSON Schema of a report: its sections and the blocks in them. Each block type has an object
// of its own in BLOCKS, picked by its `type`; the issues that build a block type add it here.
import type { FromSchema } from "json-schema-to-ts";
import { DRAFT, object, schemaAddress, schemaVersion, text } from "./build.ts";
import { LIMITS } from "./limits.ts";

const REPORT_VERSION = 1;
export const REPORT_FILE = "report-1.json";

/** The `type` of a block, and its description. */
function blockType<const T extends string>(type: T) {
  return { description: "The kind of block.", const: type } as const;
}

const heading = object(
  "A heading. Level 1 is the largest.",
  {
    type: blockType("heading"),
    text: { ...text("The heading's text.", LIMITS.title), minLength: 1 },
    level: { type: "integer", description: "1, 2 or 3. Default 1.", minimum: 1, maximum: 3 },
  },
  ["type", "text"],
);

const textBlock = {
  ...object(
    "Text in Markdown or as an HTML fragment, with either `markdown` or `html`. Both are sanitised: no scripts, forms, frames or external images.",
    {
      type: blockType("text"),
      markdown: text("The text in Markdown. Raw HTML in it is not rendered.", LIMITS.text),
      html: text("The text as an HTML fragment.", LIMITS.text),
    },
    ["type"],
  ),
  oneOf: [{ required: ["markdown"] }, { required: ["html"] }],
} as const;

/** Every block type, by its `type`. */
const BLOCKS = { heading, text: textBlock } as const;

const section = object(
  "A part of the report: an optional title and its blocks, in order.",
  {
    title: text("The section's title.", LIMITS.title),
    blocks: {
      type: "array",
      description: `The blocks of the section, at most ${String(LIMITS.blocks)}.`,
      maxItems: LIMITS.blocks,
      items: {
        description: `A block. Its \`type\` is one of ${Object.keys(BLOCKS).join(", ")}.`,
        oneOf: [heading, textBlock],
      },
    },
  },
  ["blocks"],
);

/** The schema of a report, without its absolute `$id`. */
export const reportSchema = {
  $schema: DRAFT,
  $id: REPORT_FILE,
  title: `Pagestone report, schema version ${String(REPORT_VERSION)}`,
  ...object(
    "What a PDF holds: its sections, each with its blocks. The field names are public interface.",
    {
      $schema: schemaAddress(LIMITS.address),
      schemaVersion: schemaVersion(REPORT_VERSION),
      title: text("The report's title.", LIMITS.title),
      sections: {
        type: "array",
        description: `The sections, in order: at least one, at most ${String(LIMITS.sections)}.`,
        minItems: 1,
        maxItems: LIMITS.sections,
        items: section,
      },
    },
    ["schemaVersion", "sections"],
  ),
} as const;

export type Report = FromSchema<typeof reportSchema>;
