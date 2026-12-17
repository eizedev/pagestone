// The design tokens: the walk over a DTCG tree, the CSS it becomes, a length in other units, that
// the generated files match their source, and that the default design's colour pairs have enough
// contrast.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { suite, test } from "node:test";
import { generate, GENERATED } from "../../scripts/tokens.ts";
import { contrastRatio, MIN_CONTRAST } from "../../src/engine/tokens/contrast.ts";
import { cssValue, tokensToCss } from "../../src/engine/tokens/css.ts";
import {
  contrastPairs,
  defaultTokens,
  withoutContrastPair,
} from "../../src/engine/tokens/default.ts";
import type { TokenGroup } from "../../src/engine/tokens/dtcg.ts";
import { cssPixels, points, type ColorValue } from "../../src/engine/tokens/values.ts";
import { dimension, resolveTokens, srgb } from "../../src/engine/tokens/dtcg.ts";

const root = new URL("../../", import.meta.url);

suite("generated files", () => {
  test("match their source; run `npm run tokens` after a change to the tokens", async () => {
    const expected = await generate();
    for (const [kind, path] of Object.entries(GENERATED)) {
      const actual = await readFile(new URL(path, root), "utf8");
      assert.equal(actual, expected[kind as keyof typeof GENERATED], `${path} is stale`);
    }
  });
});

/** Trees resolveTokens refuses, with the message it gives: a missing target, a cycle, a missing
 * type, a clash of types, a bad name and a node that is neither token nor group. */
const BAD_TREES: [RegExp, TokenGroup][] = [
  [/points to b, which is missing/, { a: { $type: "number", $value: "{b}" } }],
  [/cycle: a -> b -> a/, { a: { $value: "{b}" }, b: { $value: "{a}" } }],
  [
    /cycle: t1 -> t2 -> t3 -> t4 -> t5 -> \.\.\. \(9 aliases\)$/,
    Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [
        `t${String(i + 1)}`,
        { $value: `{t${String(((i + 1) % 9) + 1)}}` },
      ]),
    ),
  ],
  [/a has no \$type/, { a: { $value: 1 } }],
  [
    /b is color, but its alias points to a number/,
    {
      a: { $type: "number", $value: 1 },
      b: { $type: "color", $value: "{a}" },
    },
  ],
  [/Name a\.b is not allowed/, { "a.b": { $type: "number", $value: 1 } }],
  [/Name a b is not allowed/, { "a b": { $type: "number", $value: 1 } }],
  [
    /Name toString is not allowed/,
    JSON.parse('{ "toString": { "$type": "number", "$value": 1 } }') as TokenGroup,
  ],
  [
    /Name __proto__ is not allowed/,
    JSON.parse('{ "__proto__": { "x": { "$type": "number", "$value": 1 } } }') as TokenGroup,
  ],
  [/a is neither a token nor a group/, JSON.parse('{ "a": null }') as TokenGroup],
];

suite("resolveTokens", () => {
  test("takes the type from the token, else from the closest group", () => {
    // a group's $type is not part of TokenGroup, so the tree comes as from a file
    const tree = JSON.parse(`{
      "$type": "dimension",
      "gap": { "$value": { "value": 4, "unit": "pt" } },
      "weight": { "$type": "fontWeight", "bold": { "$value": 700 } },
      "ratio": { "$type": "number", "$value": 1.5 }
    }`) as TokenGroup;
    assert.deepEqual(
      resolveTokens(tree).map(({ path, type }) => [path.join("."), type]),
      [
        ["gap", "dimension"],
        ["weight.bold", "fontWeight"],
        ["ratio", "number"],
      ],
    );
  });

  test("resolves an alias, through other aliases, to its target's type and value", () => {
    const tree: TokenGroup = {
      base: { $type: "color", $value: srgb("#336699") },
      middle: { $value: "{base}" },
      top: { $value: "{middle}" },
    };
    const top = resolveTokens(tree).at(-1);
    assert.deepEqual(top, {
      path: ["top"],
      type: "color",
      value: srgb("#336699"),
      aliasOf: ["middle"],
    });
  });

  for (const [message, tree] of BAD_TREES) {
    test(`throws ${String(message)}`, () => {
      assert.throws(() => resolveTokens(tree), message);
    });
  }
});

suite("lengths in other units", () => {
  test("are 72 pt, 25.4 mm or 96 px to the inch, and a rem is 16 px", () => {
    assert.equal(points({ value: 25.4, unit: "mm" }), 72);
    assert.equal(points({ value: 96, unit: "px" }), 72);
    assert.equal(points({ value: 6, unit: "rem" }), 72);
    assert.equal(cssPixels({ value: 72, unit: "pt" }), 96);
    assert.equal(cssPixels({ value: 1, unit: "rem" }), 16);
  });

  test("in CSS pixels are bit for bit what the chart theme drew from 96 / 72 and 96 / 25.4", () => {
    // a chart writes a font size with every digit, so a pixel one bit off changes its SVG
    for (let i = 0; i <= 2000; i++) {
      const value = i * 0.0731;
      assert.equal(cssPixels({ value, unit: "px" }), value);
      assert.equal(cssPixels({ value, unit: "pt" }), value * (96 / 72));
      assert.equal(cssPixels({ value, unit: "mm" }), value * (96 / 25.4));
    }
  });
});

suite("CSS", () => {
  test("writes each kind of value as CSS text", () => {
    const tree: TokenGroup = {
      c: { $type: "color", $value: { ...srgb("#336699"), alpha: 0.5 } },
      d: { $type: "dimension", $value: dimension(20, "mm") },
      f: { $type: "fontFamily", $value: ["Noto Sans", "system-ui"] },
      w: { $type: "fontWeight", $value: 600 },
    };
    assert.deepEqual(
      resolveTokens(tree).map((token) => cssValue(token)),
      ["#33669980", "20mm", '"Noto Sans", system-ui', "600"],
    );
  });

  test("throws on a number that is not finite, instead of writing it", () => {
    const trees: TokenGroup[] = [
      { n: { $type: "number", $value: Number.NaN } },
      { w: { $type: "fontWeight", $value: Number.POSITIVE_INFINITY } },
      { d: { $type: "dimension", $value: dimension(Number.NaN, "pt") } },
      { c: { $type: "color", $value: { colorSpace: "srgb", components: [Number.NaN, 0, 0] } } },
    ];
    for (const tree of trees) assert.throws(() => tokensToCss(tree), /is not a finite number/);
  });

  test("throws on a unit that is not a CSS length unit of the list, even without validation", () => {
    const value = { value: 1, unit: "px;}</style>" } as unknown as ReturnType<typeof dimension>;
    assert.throws(() => tokensToCss({ d: { $type: "dimension", $value: value } }), /is not a/);
  });

  test("names every token by its path, and keeps an alias as var() of its target", () => {
    const tree: TokenGroup = {
      a: { b: { $type: "number", $value: 1 } },
      c: { $value: "{a.b}" },
    };
    assert.equal(tokensToCss(tree), ":root {\n  --ps-a-b: 1;\n  --ps-c: var(--ps-a-b);\n}\n");
  });

  test("throws when two tokens become the same custom property", () => {
    const tree: TokenGroup = {
      a: { "b-c": { $type: "number", $value: 1 } },
      "a-b": { c: { $type: "number", $value: 2 } },
    };
    assert.throws(() => tokensToCss(tree), /Two tokens become --ps-a-b-c/);
  });
});

suite("contrast", () => {
  test("is 21 for black on white and 1 for a colour on itself", () => {
    assert.equal(contrastRatio(srgb("#000000"), srgb("#ffffff")), 21);
    assert.equal(contrastRatio(srgb("#2563eb"), srgb("#2563eb")), 1);
  });

  const colors = new Map(
    resolveTokens(defaultTokens)
      .filter((token) => token.type === "color")
      .map((token) => [token.path.join("."), token.value as ColorValue]),
  );

  test("every colour token is in a pair, or has a reason why not", () => {
    const paired = new Set(contrastPairs.flatMap(({ fore, back }) => [fore, back]));
    const unpaired = [...colors.keys()].filter((name) => !paired.has(name));
    assert.deepEqual(unpaired.sort(), Object.keys(withoutContrastPair).sort());
  });

  for (const { fore, back, use } of contrastPairs) {
    test(`${fore} on ${back} is readable as ${use}`, () => {
      const [a, b] = [colors.get(fore), colors.get(back)];
      assert.ok(a && b, `${fore} and ${back} are colour tokens`);
      assert.ok(a.alpha === undefined && b.alpha === undefined, "both colours are opaque");
      const ratio = contrastRatio(a, b);
      assert.ok(
        ratio >= MIN_CONTRAST[use],
        `${ratio.toFixed(2)}:1 is below ${String(MIN_CONTRAST[use])}:1`,
      );
    });
  }
});
