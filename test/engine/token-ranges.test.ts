// The ranges of design token values that set a measure of the page: a length within the largest
// PDF page side in each unit, and a number token within its limit, each refused with its path and
// a hint, also when the token takes its type from its group.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { validateTokens } from "../../src/engine/schema/validate.ts";
import { FONT_WEIGHT } from "../../src/engine/tokens/values.ts";
import { brief, errors, tokens } from "./documents.ts";

const valid = (tree: unknown) => validateTokens(tokens(tree)).valid;

suite("lengths", () => {
  test("past the largest PDF page side, in their unit, are refused with their path and the bound", () => {
    // 14400 pt is 200 inches; a rem counts as 16 px, a px as 0.75 pt
    const largest = { pt: 14400, mm: 5080, px: 19200, rem: 1200 };
    for (const [unit, bound] of Object.entries(largest)) {
      for (const value of [bound, -bound]) {
        assert.equal(valid({ d: { $type: "dimension", $value: { value, unit } } }), true, unit);
      }
      for (const [value, code] of [
        [bound + 1, "maximum"],
        [-bound - 1, "minimum"],
      ] as const) {
        const tree = { d: { $type: "dimension", $value: { value, unit } } };
        const found = errors(validateTokens(tokens(tree)));
        assert.deepEqual(
          brief(found),
          [`/tokens/d/$value/value ${code}`],
          `${String(value)}${unit}`,
        );
        assert.match(found[0]?.hint ?? "", new RegExp(String(bound)));
      }
    }
  });

  test("hold for a token that takes its type from its group", () => {
    const tree = { size: { $type: "dimension", d: { $value: { value: 1e308, unit: "mm" } } } };
    const found = errors(validateTokens(tokens(tree)));
    assert.deepEqual(brief(found), ["/tokens/size/d/$value/value maximum"]);
    assert.match(found[0]?.hint ?? "", /5080/);
  });
});

suite("number tokens", () => {
  test("outside their range are refused with their path and the bound", () => {
    for (const value of [1000, -1000, 0.001]) {
      assert.equal(valid({ n: { $type: "number", $value: value } }), true, String(value));
    }
    for (const [value, code] of [
      [1001, "maximum"],
      [-1001, "minimum"],
    ] as const) {
      const found = errors(validateTokens(tokens({ n: { $type: "number", $value: value } })));
      assert.deepEqual(brief(found), [`/tokens/n/$value ${code}`]);
      assert.match(found[0]?.hint ?? "", /1000/);
    }
  });

  test("outside their range are refused when the token takes its type from its group", () => {
    const found = errors(
      validateTokens(tokens({ ratio: { $type: "number", n: { $value: 1e6 } } })),
    );
    assert.deepEqual(brief(found), ["/tokens/ratio/n/$value anyOf"]);
    assert.match(found[0]?.hint ?? "", /number from -1000 to 1000/);
  });

  test("take every number a font weight allows", () => {
    // a token typed by its group passes the schema as any type; if a weight passed where its own
    // type, number, refuses the value, check.ts would see only a number and let it through
    for (const value of [FONT_WEIGHT.minimum, FONT_WEIGHT.maximum]) {
      assert.equal(valid({ n: { $type: "number", $value: value } }), true, String(value));
    }
  });
});
