// The warning of a report that prints characters no bundled font has (#298): when it comes, what
// it says, and that it holds none of the characters.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { fontNeeds } from "../../../src/engine/fonts/embed.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { Block, Report } from "../../../src/engine/schema/types.ts";
import { checkDocument, renderDocument } from "../../../src/engine/templates/document.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";

const text = (content: string): Block => ({ type: "text", format: "markdown", content });

/** The warnings of a report with this title and text, rendered and checked. */
async function warningsOf(title: string, content = "Hello"): Promise<RenderWarning[][]> {
  const report: Report = { schemaVersion: 1, title, sections: [{ blocks: [text(content)] }] };
  const runs: RenderWarning[][] = [];
  for (const run of [renderDocument, checkDocument]) {
    const warnings: RenderWarning[] = [];
    const context = {
      locale: resolveLocale({ tag: "en-GB" }),
      data: () => undefined,
      warn: (warning: RenderWarning) => warnings.push(warning),
    };
    await run({ report }, context);
    runs.push(warnings);
  }
  return runs;
}

suite("characters no bundled font has", () => {
  test("a report that prints them warns, with their number and without them", async () => {
    for (const warnings of await warningsOf("报告 报告", "Umsatz 国")) {
      assert.deepEqual(
        warnings.map(({ code, message, path }) => ({ code, message, path })),
        [
          {
            code: "text-glyph-missing",
            message: "The report prints 3 different characters that no bundled font has.",
            path: undefined,
          },
        ],
      );
      assert.match(warnings[0]?.hint ?? "", /font of the machine/);
      assert.doesNotMatch(JSON.stringify(warnings), /[报告国]|\\u/);
    }
  });

  test("a report in the scripts of the bundled fonts does not warn", async () => {
    // Latin in Inter, Greek, Cyrillic and symbols in DejaVu Sans
    for (const warnings of await warningsOf("Größe Ωμέγα Привет → ✓", "Łódź ≥ 5 €")) {
      assert.deepEqual(warnings, []);
    }
  });

  test("count each character once, also written as a reference or as a CSS escape", () => {
    assert.deepEqual(fontNeeds("Hello"), { symbols: false, missing: 0 });
    assert.deepEqual(fontNeeds("a → b"), { symbols: true, missing: 0 });
    assert.deepEqual(fontNeeds("国国 &#x56fd; &#22269;"), { symbols: true, missing: 1 });
    assert.deepEqual(fontNeeds("", ['b::after { content: "\\56fd" }']), {
      symbols: true,
      missing: 1,
    });
    // an emoji DejaVu Sans has, one it lacks, and a joiner that prints nothing
    assert.deepEqual(fontNeeds("😀🚀\u200d"), { symbols: true, missing: 1 });
  });
});
