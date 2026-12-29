// The JSON Schema of a report: its sections and the blocks in them. Each block type has a schema
// of its own in blocks/, picked by its `type`; blocks/index.ts lists them. The content blocks are
// also in `$defs`, where a column of a columns block refers to them.
import { CONTENT_BLOCK } from "./blocks/columns.ts";
import { blockItem, CONTENT_RULES, CONTENT_TYPES } from "./blocks/content.ts";
import { BLOCK_RULES, BLOCK_TYPES } from "./blocks/index.ts";
import { DRAFT, flag, object, schemaAddress, schemaVersion, text } from "./build.ts";
import { LIMITS } from "./limits.ts";
import { namedValues } from "./values.ts";

const REPORT_VERSION = 1;
export const REPORT_FILE = "report-1.json";

const section = object(
  "A part of the report: an optional title and its blocks, in order.",
  {
    title: text("The section's title.", LIMITS.title),
    orientation: {
      description:
        "Which way the section's pages lie, such as landscape for a wide table in a portrait report. A section turned against the pages before it starts on a new page, and page numbers run on. Default: the template's page.",
      enum: ["portrait", "landscape"],
    },
    blocks: {
      type: "array",
      description: `The blocks of the section, at most ${String(LIMITS.blocks)}.`,
      maxItems: LIMITS.blocks,
      items: blockItem(BLOCK_TYPES, BLOCK_RULES),
    },
  },
  ["blocks"],
);

/** The schema of a report, without its absolute `$id`. */
export const reportSchema = {
  $schema: DRAFT,
  $id: REPORT_FILE,
  title: `Report, schema version ${String(REPORT_VERSION)}`,
  $defs: { [CONTENT_BLOCK]: blockItem(CONTENT_TYPES, CONTENT_RULES) },
  ...object(
    "What a PDF holds: its sections, each with its blocks. The field names are public interface.",
    {
      $schema: schemaAddress(LIMITS.address),
      schemaVersion: schemaVersion(REPORT_VERSION),
      title: text("The report's title.", LIMITS.title),
      values: namedValues,
      newPagePerSection: flag(
        "Whether each section after the first starts on a new page, in every template. Default false. A pagebreak block ends a page anywhere.",
      ),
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
