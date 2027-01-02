// The mistakes in a design sent with a request: each comes back at its place and with its rule, as in a
// design.json of a template's folder. All mistakes against the schema come at once, whatever else is wrong beside
// the design; those of the checks after it, such as an alias to no token, come later, once the request passes the schema.
import assert from "node:assert/strict";
import { test } from "node:test";
import { schemaErrors, type SchemaError } from "../../../src/engine/schema/errors.ts";
import { validateRequest, validateTokens } from "../../../src/engine/schema/validate.ts";
import { colour, designOf, PLAIN, points } from "../operator-design.ts";

const RANGE = ["0", "1", "2"].map((n) => `/tokens/color/accent/$value/components/${n} maximum`);
const bright = colour(9, 9, 9);

/** A design, and the place in it and the code of every mistake. */
const MISTAKES: Record<string, readonly [tokens: object, errors: readonly string[]]> = {
  "a name with a space": [
    { color: { "Brand Blue": colour(0, 0, 1) } },
    ["/tokens/color/Brand Blue pattern"],
  ],
  "a name with a dot": [
    { color: { "brand.blue": colour(0, 0, 1) } },
    ["/tokens/color/brand.blue pattern"],
  ],
  "a misspelt $value": [
    { color: { accent: { $type: "color", $valu: 1 } } },
    ["/tokens/color/accent/$valu pattern"],
  ],
  "an unknown field of a token": [
    { color: { accent: { ...colour(0, 0, 1), hover: 1 } } },
    ["/tokens/color/accent/hover additionalProperties"],
  ],
  "an unknown field of a value": [
    { color: { accent: { $type: "color", $value: { ...bright.$value, zz: 1 } } } },
    [...RANGE, "/tokens/color/accent/$value/zz additionalProperties"],
  ],
  "a field of the wrong type in a value": [
    { color: { accent: { $type: "color", $value: { ...bright.$value, hex: 1 } } } },
    [...RANGE, "/tokens/color/accent/$value/hex type"],
  ],
  "a value without a type of its own": [
    { color: { $type: "color", accent: { $value: bright.$value } } },
    RANGE,
  ],
  "an unknown field of a value without a type of its own": [
    { color: { $type: "color", accent: { $value: { ...bright.$value, zz: 1 } } } },
    ["/tokens/color/accent/$value anyOf"],
  ],
  "a length beyond the limit beside an unknown field": [
    { color: { accent: { ...colour(0, 0, 1), hover: 1 } }, page: { width: points(1e8) } },
    ["/tokens/color/accent/hover additionalProperties", "/tokens/page/width/$value/value maximum"],
  ],
  "mistakes at three levels": [
    {
      "Brand Blue": {},
      color: { accent: { ...bright, hover: 1 } },
      page: { margin: { top: { $type: "dimension", $value: { value: 1, unit: "em" } } } },
    },
    [
      "/tokens/Brand Blue pattern",
      ...RANGE,
      "/tokens/color/accent/hover additionalProperties",
      "/tokens/page/margin/top/$value/unit enum",
    ],
  ],
};

const brief = (errors: readonly SchemaError[]) =>
  errors.map(({ path, code }) => `${path} ${code}`).sort();

/** The errors of `design` as a file, and as a request sends it, with the fields `beside` it. */
function errorsOf(design: unknown, beside: object = {}) {
  const file = validateTokens(design);
  const sent = validateRequest({ ...PLAIN, template: { design, ...beside } });
  return {
    file: file.valid ? [] : brief(file.errors),
    sent: sent.valid ? [] : brief(sent.errors),
  };
}

const at = (errors: readonly string[]) => errors.map((error) => `/template/design${error}`).sort();

for (const [what, [tokens, errors]] of Object.entries(MISTAKES)) {
  test(`${what} is told at its place`, () => {
    const found = errorsOf(designOf(tokens));
    assert.deepEqual(found.file, [...errors].sort());
    assert.deepEqual(found.sent, at(errors));
    const withCss = errorsOf(designOf(tokens), { css: "body{}" });
    assert.deepEqual(withCss.sent, [...at(errors), "/template/css additionalProperties"].sort());
  });
}

/** Whole numbers below `most`, the same ones in every run. */
function numbers(seed: number) {
  let state = seed;
  return (most: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % most;
  };
}

/** Tokens with a mistake in each, in a group that gives no type and in one that does. */
const WRONG_TOKENS: readonly object[] = [
  bright,
  { ...bright, hover: 1 },
  { $type: "color", $value: { ...bright.$value, zz: 1 } },
  { $type: "color", $value: "red" },
  { $type: "nothing", $value: 1 },
  { $type: "color", $valu: 1 },
  { $value: { value: 1e8, unit: "mm" } },
  { $value: { value: 1, unit: "mm", zz: 1 } },
  { $value: { zz: 1 } },
  { $value: [] },
  { $type: "dimension", $value: { value: "1", unit: "px", zz: 1 } },
  { ...colour(0, 0, 1), $deprecated: { zz: 1 } },
  { ...colour(0, 0, 1), $description: 5 },
  { $type: "fontFamily", $value: [1, { zz: 1 }] },
  { $value: "{color.nowhere}" },
];
const NAMES = ["accent", "link", "Brand Blue", "brand.blue", "$valu", "toString", "x"] as const;

/** A design with one to four mistakes, some of them beside the tokens. */
function wrongDesign(next: (most: number) => number): unknown {
  const pick = <T>(list: readonly T[]) => list[next(list.length)] as T;
  const groups: Record<string, Record<string, unknown>> = {};
  for (let mistakes = 1 + next(4); mistakes > 0; mistakes--) {
    const group = (groups[pick(["color", "page", "own", "a b"])] ??= {});
    if (next(3) === 0) group.$type = pick(["color", "dimension", "nothing"]);
    group[pick(NAMES)] = next(4) === 0 ? { deeper: pick(WRONG_TOKENS) } : pick(WRONG_TOKENS);
  }
  return { ...designOf(groups), ...(next(4) === 0 ? { css: 1 } : {}) };
}

test("a sent design has the errors of the same design in a folder", () => {
  const next = numbers(7);
  for (let run = 0; run < 1000; run++) {
    const design = wrongDesign(next);
    const { file, sent } = errorsOf(design);
    const shown = JSON.stringify(design);
    assert.ok(file.length > 0, shown);
    // the checks beyond the schema, such as an alias to no token, wait until the whole request passes it
    const ofSchema = at(file.filter((error) => !/ (alias|type)[A-Z]/.test(error)));
    assert.deepEqual(sent, ofSchema.length > 0 ? ofSchema : at(file), shown);
    const beside = errorsOf(design, { zz: 1 }).sent;
    assert.deepEqual(beside, [...ofSchema, "/template/zz additionalProperties"].sort(), shown);
  }
});

test("the errors of thousands of wrong tokens come at once", () => {
  const groups: [string, object][] = Array.from({ length: 24 }, (_, group) => [
    `g${String(group)}`,
    Object.fromEntries(
      Array.from({ length: 190 }, (_each, token) => [`t${String(token)}`, { $value: true }]),
    ),
  ]);
  const started = performance.now();
  const { sent } = errorsOf(designOf(Object.fromEntries(groups)));
  // well under a second; far over this limit when the work grows with the square of the errors
  assert.ok(performance.now() - started < 5000);
  assert.ok(sent.length > 100);
});

test("a document the validator refuses without a reason has an error all the same", () => {
  const unit = { instanceLocation: "#", keyword: "false", keywordLocation: "#", error: "" };
  const found = schemaErrors([unit], {}, { schemas: { "a.json": {} }, root: "a.json" });
  assert.deepEqual(brief(found), [" schema"]);
});
