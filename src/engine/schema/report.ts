// The JSON Schema of a report: its sections and the blocks in them. Each block type has a schema
// of its own in blocks/, picked by its `type`; blocks/index.ts lists them.
import { BLOCK_RULES, BLOCK_TYPES } from "./blocks/index.ts";
import { DRAFT, object, schemaAddress, schemaVersion, text } from "./build.ts";
import { LIMITS } from "./limits.ts";

const REPORT_VERSION = 1;
export const REPORT_FILE = "report-1.json";

const section = object(
  "A part of the report: an optional title and its blocks, in order.",
  {
    title: text("The section's title.", LIMITS.title),
    blocks: {
      type: "array",
      description: `The blocks of the section, at most ${String(LIMITS.blocks)}.`,
      maxItems: LIMITS.blocks,
      items: {
        type: "object",
        description: `A block. Its \`type\` is one of ${BLOCK_TYPES.join(", ")}.`,
        properties: {
          type: {
            description: `The kind of block: one of ${BLOCK_TYPES.join(", ")}.`,
            enum: BLOCK_TYPES,
          },
        },
        required: ["type"],
        allOf: BLOCK_RULES,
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
