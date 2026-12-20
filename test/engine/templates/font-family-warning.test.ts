// The warning of a design that names first a font family that is not bundled (#557): when it
// comes, where it points in the request, and that bundled families stay silent.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkRender, validateRequest, type RenderWarning } from "../../../src/engine/index.ts";

const family = (...names: string[]) => ({ $type: "fontFamily", $value: names });

/** The warnings of checking a one-line report with a design of these font families. */
async function warningsOf(families: Record<string, unknown>): Promise<readonly RenderWarning[]> {
  const checked = validateRequest({
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks: [{ type: "heading", text: "Uptime" }] }] },
    tokens: { schemaVersion: 1, tokens: { font: { family: families } } },
  });
  assert.ok(checked.valid, JSON.stringify(checked));
  return checkRender(checked.value, {});
}

suite("a font family that is not bundled", () => {
  test("a list that starts with another family, a generic one included, warns at its token", async () => {
    const warnings = await warningsOf({
      body: family("Source Sans 3", "sans-serif"),
      mono: family("monospace"),
    });
    assert.deepEqual(
      warnings.map(({ code, path }) => ({ code, path })),
      [
        { code: "font-unavailable", path: "/tokens/tokens/font/family/body" },
        { code: "font-unavailable", path: "/tokens/tokens/font/family/mono" },
      ],
    );
    const [first] = warnings;
    assert.ok(first);
    assert.equal(
      first.message,
      "font.family.body starts with a font family that is not bundled: its text prints in that family only where the machine has it, otherwise in the next family of the list.",
    );
    assert.match(first.hint, /Inter, JetBrains Mono or DejaVu Sans/);
  });

  test("a single name warns, and an alias warns at the token that has it", async () => {
    const paths = (
      await warningsOf({
        display: { $type: "fontFamily", $value: "Georgia" },
        body: { $value: "{font.family.display}" },
      })
    ).map(({ path }) => path);
    assert.deepEqual(paths, [
      "/tokens/tokens/font/family/display",
      "/tokens/tokens/font/family/body",
    ]);
  });

  test("a bundled family first, in any case, and a design without family tokens stay silent", async () => {
    assert.deepEqual(
      await warningsOf({
        body: family("inter", "Source Sans 3"),
        mono: family("JetBrains Mono"),
        symbols: family("DejaVu Sans"),
      }),
      [],
    );
    assert.deepEqual(await warningsOf({}), []);
  });
});
