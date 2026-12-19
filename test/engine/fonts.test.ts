// The widths charts measure text with: generated from Inter's own files, and read back right.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { suite, test } from "node:test";
import {
  generate,
  generateSymbols,
  GENERATED,
  GENERATED_SYMBOLS,
} from "../../scripts/font-metrics.ts";
import { textWidth } from "../../src/engine/fonts/metrics.ts";

suite("font metrics", () => {
  test("the generated widths match the font files", async () => {
    const actual = await readFile(new URL(`../../${GENERATED}`, import.meta.url), "utf8");
    assert.equal(actual, await generate(), `${GENERATED} is stale: run npm run fonts`);
  });

  test("the generated characters of the symbol font match its files", async () => {
    const actual = await readFile(new URL(`../../${GENERATED_SYMBOLS}`, import.meta.url), "utf8");
    assert.equal(
      actual,
      await generateSymbols(),
      `${GENERATED_SYMBOLS} is stale: run npm run fonts`,
    );
  });

  test("measure Inter's advance widths, bold wider than regular", () => {
    // Inter's "A" is 1413 of 2048 units wide in the regular face
    assert.equal(textWidth("A", 2048, "regular"), 1413);
    assert.equal(textWidth("AA", 1, "regular"), (2 * 1413) / 2048);
    assert.ok(textWidth("Availability", 10, "bold") > textWidth("Availability", 10, "regular"));
    assert.ok(textWidth("Größe Ł", 10, "regular") > 0);
  });

  test("count a character Inter lacks as one em", () => {
    assert.equal(textWidth("国", 12, "regular"), 12);
    assert.equal(textWidth("😀", 10, "bold"), 10);
  });
});
