// The rules for the tokens the templates read (#27): the margins across each side leave room on
// the page, lengths and line heights are not negative, and those tokens keep their type. A design
// replaces the default tokens one by one, so a rule reads the default where the design is silent.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { validateRequest, validateTokens } from "../../src/engine/schema/validate.ts";
import { defaultTokens } from "../../src/engine/tokens/default.ts";
import { brief, errors, report, tokens } from "./documents.ts";

const length = (value: number, unit = "mm") => ({ $type: "dimension", $value: { value, unit } });
const valid = (tree: unknown) => validateTokens(tokens(tree)).valid;
const found = (tree: unknown) => brief(errors(validateTokens(tokens(tree))));

suite("the margins", () => {
  test("of the default design leave room on its page", () => {
    assert.equal(valid(defaultTokens), true);
  });

  test("that fill a side of the page are refused at the design's token, naming the others", () => {
    // the default page is 297 mm high
    const tree = { page: { margin: { top: length(150), bottom: length(147) } } };
    const [error] = errors(validateTokens(tokens(tree)));
    assert.equal(error?.path, "/tokens/page/margin/top");
    assert.equal(error.code, "pageMargins");
    for (const name of ["page.margin.top", "page.margin.bottom", "page.height"]) {
      assert.ok(error.message.includes(name), name);
    }
    assert.equal(valid({ page: { margin: { top: length(150), bottom: length(146) } } }), true);
  });

  test("of the default design are held against a narrower page the design sets", () => {
    // the default inside and outside margins are 20 mm each
    assert.deepEqual(found({ page: { width: length(40) } }), ["/tokens/page/width pageMargins"]);
    assert.equal(valid({ page: { width: length(41) } }), true);
  });

  test("are compared across units", () => {
    // 40 mm are 151.18 px
    assert.deepEqual(found({ page: { width: length(151, "px") } }), [
      "/tokens/page/width pageMargins",
    ]);
    assert.equal(valid({ page: { width: length(152, "px") } }), true);
    // a rem counts as 16 px: 10 rem are 42.3 mm
    assert.equal(valid({ page: { width: length(10, "rem") } }), true);
    assert.equal(valid({ page: { width: length(9, "rem") } }), false);
  });

  test("are held against the page upright: a landscape template turns it", () => {
    // a label 30 mm wide with 20 mm at top and bottom has room upright, none turned
    const label = {
      page: {
        width: length(30),
        height: length(100),
        margin: { top: length(20), bottom: length(20), inside: length(5), outside: length(5) },
      },
    };
    assert.equal(valid(label), true);
  });

  test("of a request's design are refused at their place in the request", () => {
    const tree = { page: { margin: { inside: length(110), outside: length(100) } } };
    const request = { schemaVersion: 1, report: report(), tokens: tokens(tree) };
    assert.deepEqual(brief(errors(validateRequest(request))), [
      "/tokens/tokens/page/margin/inside pageMargins",
    ]);
  });
});

suite("lengths and line heights the templates read", () => {
  test("below zero, or at zero where a page or a type size needs more, are refused", () => {
    const refused = [
      { page: { width: length(0) } },
      { page: { height: length(-1) } },
      { page: { margin: { top: length(-1) } } },
      { font: { size: { body: length(0, "pt") } } },
      { font: { size: { h1: length(-2, "pt") } } },
      { font: { "line-height": { body: { $type: "number", $value: 0 } } } },
      { space: { "4": length(-1, "pt") } },
      { border: { radius: length(-0.5, "pt") } },
      { logo: { width: length(0) } },
    ];
    for (const tree of refused) {
      const [entry = ""] = found(tree);
      assert.match(entry, / tokenRange$/, JSON.stringify(tree));
    }
  });

  test("at zero where the templates allow it pass", () => {
    const tree = {
      page: { margin: { top: length(0), bottom: length(0) } },
      space: { "1": length(0, "pt") },
      border: { width: { default: length(0, "pt") } },
    };
    assert.equal(valid(tree), true);
  });

  test("of another type are refused, and their side of the page waits for the fix", () => {
    const tree = {
      page: { width: { $type: "number", $value: 210 }, margin: { inside: length(300) } },
      font: { "line-height": { body: length(1, "pt") } },
      logo: { height: { $type: "number", $value: 18 } },
    };
    assert.deepEqual(found(tree), [
      "/tokens/page/width typeMismatch",
      "/tokens/font/line-height/body typeMismatch",
      "/tokens/logo/height typeMismatch",
    ]);
  });

  test("that the default design does not have are free, also inside its groups", () => {
    assert.equal(valid({ brand: { offset: length(-5) } }), true);
    const tree = {
      border: { color: { $type: "color", $value: "{brand.ink}" } },
      brand: { ink: { $type: "color", $value: { colorSpace: "srgb", components: [0, 0, 0] } } },
      space: { scale: { $type: "number", $value: -2 } },
      font: { size: { huge: length(-2, "pt") } },
    };
    assert.equal(valid(tree), true);
  });
});

suite("aliases", () => {
  test("are read through, for the margins as for their page", () => {
    const tree = { sheet: { short: length(30) }, page: { height: { $value: "{sheet.short}" } } };
    assert.deepEqual(found(tree), ["/tokens/page/height pageMargins"]);
  });

  test("to a token that does not fit are reported at the target only", () => {
    // the group gives `bad` the type dimension, which its number does not fit
    const tree = {
      sizes: { $type: "dimension", bad: { $value: 1 } },
      page: { width: { $value: "{sizes.bad}" } },
    };
    assert.deepEqual(found(tree), ["/tokens/sizes/bad typeMismatch"]);
  });
});
