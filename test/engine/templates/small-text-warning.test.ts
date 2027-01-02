// The warning of a design whose smallest text prints below 7 pt (#435): when it comes, where it
// names, and that the default design's 7.5 pt stays silent.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkRender, validateRequest, type RenderWarning } from "../../../src/engine/index.ts";
import { designOf, wearing } from "../operator-design.ts";

const pt = (value: number) => ({ $type: "dimension", $value: { value, unit: "pt" } });

/** The warnings of checking a one-line report with a design of these font sizes. */
async function warningsOf(size: Record<string, unknown>): Promise<readonly RenderWarning[]> {
  const checked = validateRequest({
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks: [{ type: "heading", text: "Uptime" }] }] },
  });
  assert.ok(checked.valid, JSON.stringify(checked));
  return checkRender(checked.value, wearing(designOf({ font: { size } })));
}

suite("text too small to read", () => {
  test("font.size.small and font.size.chart below 7 pt warn at their tokens", async () => {
    const warnings = await warningsOf({ small: pt(6.5), chart: pt(5), body: pt(6) });
    assert.deepEqual(
      warnings.map(({ code, message }) => ({ code, message })),
      [
        {
          code: "text-too-small",
          message: "In the template's design, font.size.small prints text smaller than 7 pt.",
        },
        {
          code: "text-too-small",
          message: "In the template's design, font.size.chart prints text smaller than 7 pt.",
        },
      ],
    );
    assert.match(warnings[0]?.hint ?? "", /at least 7 pt/);
  });

  test("the size compares across units, and an alias warns at the token that has it", async () => {
    // 2.4 mm is 6.8 pt; 9.34 px is just above 7 pt
    const mm = { $type: "dimension", $value: { value: 2.4, unit: "mm" } };
    const px = { $type: "dimension", $value: { value: 9.34, unit: "px" } };
    const messages = (
      await warningsOf({ caption: mm, small: { $value: "{font.size.caption}" }, chart: px })
    ).map(({ message }) => message);
    assert.equal(messages.length, 1);
    assert.match(messages[0] ?? "", /font\.size\.small prints/);
  });

  test("7 pt, the default 7.5 pt and a design without the tokens stay silent", async () => {
    assert.deepEqual(await warningsOf({ small: pt(7), chart: pt(7.5) }), []);
    assert.deepEqual(await warningsOf({ body: pt(9) }), []);
  });
});
