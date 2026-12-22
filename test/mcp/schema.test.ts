// get_schema's block parts: every block type a section of report-1.json takes, each a schema that
// resolves on its own (#451).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";
import { Validator } from "@cfworker/json-schema";
import { validateWith } from "../../src/engine/index.ts";
import { TOOLS } from "../../src/mcp/definitions.ts";
import { schemaOf } from "../../src/mcp/schema.ts";

const BASE = "https://pagestone.dev/schemas/";
const report = JSON.parse(
  readFileSync(new URL("../../docs/schemas/report-1.json", import.meta.url), "utf8"),
) as { properties: { sections: { items: { properties: { blocks: { items: unknown } } } } } };
const blockSchema = report.properties.sections.items.properties.blocks.items as {
  properties: { type: { enum: string[] } };
};
const BLOCK_TYPES = blockSchema.properties.type.enum;

/** The part of `block`, or a failed assertion. */
function partOf(block: string): Record<string, unknown> {
  const outcome = schemaOf(BASE, "report", block);
  assert.ok("value" in outcome, `${block}: ${JSON.stringify(outcome)}`);
  return outcome.value.schema;
}

suite("get_schema's block types", () => {
  test("are every block type of report-1.json, cover, columns and pagebreak too", () => {
    for (const layout of ["cover", "columns", "pagebreak"]) assert.ok(BLOCK_TYPES.includes(layout));
    for (const block of BLOCK_TYPES) partOf(block);
    const unknown = schemaOf(BASE, "report", "nope");
    assert.ok("problem" in unknown);
    assert.equal(
      unknown.problem.hint,
      `Ask for document report with one of the block types: ${BLOCK_TYPES.join(", ")}.`,
    );
  });

  test("need the document, which the hint of a call without one says", () => {
    const { input } = TOOLS["get_schema"] ?? assert.fail("no get_schema");
    const checked = validateWith(input, "get_schema", { block: "chart" });
    const [error] = checked.valid ? [] : checked.errors;
    assert.equal(error?.path, "/document");
    assert.match(error.hint, /With block, it must be report\.$/);
  });

  test("each resolve on their own and take a block of their type", () => {
    const examples: Record<string, unknown> = {
      cover: { type: "cover", title: "Quarterly report" },
      pagebreak: { type: "pagebreak" },
      columns: {
        type: "columns",
        columns: [
          { blocks: [{ type: "heading", text: "Left" }] },
          { blocks: [{ type: "text", format: "markdown", content: "Right" }] },
        ],
      },
      heading: { type: "heading", text: "Title" },
    };
    for (const [block, example] of Object.entries(examples)) {
      const result = new Validator(partOf(block), "2020-12").validate(example);
      assert.ok(result.valid, `${block}: ${JSON.stringify(result.errors.slice(0, 3))}`);
    }
    // a column's block is a content block: the part checks it, which it can only with its $defs
    const wrong = { type: "columns", columns: [{ blocks: [{ type: "heading" }] }] };
    assert.equal(new Validator(partOf("columns") as never, "2020-12").validate(wrong).valid, false);
  });
});
