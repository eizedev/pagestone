// What breaks the design of a template (tokens/design-file.ts): each problem names its place in
// design.json. What a font without a file does: font-family-warning.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { designIn } from "../../../src/engine/tokens/design-file.ts";
import { colour, designOf } from "../operator-design.ts";

const TRANSLUCENT = { $type: "color", $value: { ...colour(1, 0, 0).$value, alpha: 0.5 } };

for (const [what, design, path, message] of [
  ["no JSON", "{", /^$/, /^The file is not JSON/],
  ["an empty file", "", /^$/, /^The file is empty\./],
  ["the tokens without their document", { color: {} }, /./, /./],
  [
    "margins without room",
    designOf({ page: { width: { $type: "dimension", $value: { value: 9, unit: "mm" } } } }),
    /^\/tokens\/page\/width$/,
    /./,
  ],
  [
    "a colour no chart can draw",
    designOf({ color: { chart: { 1: TRANSLUCENT } } }),
    /^\/tokens\/color\/chart\/1$/,
    /opaque colours/,
  ],
] as const) {
  test(what, () => {
    const text = typeof design === "string" ? design : JSON.stringify(design);
    const problems = designIn(new TextEncoder().encode(text));
    assert.ok(Array.isArray(problems), "the design was taken");
    const [first] = problems as { path: string; message: string }[];
    assert.match(first?.path ?? "none", path);
    assert.match(first?.message ?? "", message);
  });
}

test("a colour no chart can draw is named once, at the token other tokens take it from", () => {
  const brand = { $type: "color", $value: "{color.brand}" };
  const design = designOf({
    color: { brand: TRANSLUCENT, accent: brand, chart: { 2: brand }, text: { muted: TRANSLUCENT } },
  });
  const problems = designIn(new TextEncoder().encode(JSON.stringify(design)));
  assert.ok(Array.isArray(problems));
  assert.deepEqual((problems as { path: string }[]).map(({ path }) => path).sort(), [
    "/tokens/color/brand",
    "/tokens/color/text/muted",
  ]);
});

test("problems of every kind are named at once, and none that only follows from another", () => {
  const length = (value: number, $type = "dimension") => ({ $type, $value: { value, unit: "mm" } });
  const design = designOf({
    color: {
      accent: { $type: "color", $value: "red" },
      line: { default: TRANSLUCENT, strong: TRANSLUCENT },
      chart: { 2: { $value: "{color.accent}" }, 3: { $value: "{color.gone}" } },
    },
    font: {
      size: { body: length(-3) },
      family: { body: { $type: "fontFamily", $value: ["Arial"] } },
      weight: { bold: { $type: "fontWeight", $value: 5000 } },
    },
    // right with the margin meant here, too narrow with the default one
    page: { width: length(30), margin: { inside: length(5, "number"), outside: length(5) } },
  });
  const text = JSON.stringify({ tokens: design.tokens });
  const problems = designIn(new TextEncoder().encode(text));
  assert.ok(Array.isArray(problems));
  assert.deepEqual((problems as { path: string }[]).map(({ path }) => path).sort(), [
    "/schemaVersion",
    "/tokens/color/accent/$value",
    "/tokens/color/chart/3",
    "/tokens/color/line/default",
    "/tokens/color/line/strong",
    "/tokens/font/family/body",
    "/tokens/font/size/body",
    "/tokens/font/weight/bold/$value",
    "/tokens/page/margin/inside/$value",
  ]);
});
