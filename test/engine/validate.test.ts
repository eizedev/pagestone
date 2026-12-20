// Validation of what a caller sends: every error at once, each with its path, schema path and
// hint; no value of the document in an error; limits on nesting, size and error count; and design
// token values that cannot carry text into CSS.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { LIMITS } from "../../src/engine/schema/limits.ts";
import {
  validateReport,
  validateRequest,
  validateTokens,
} from "../../src/engine/schema/validate.ts";
import { brief, errors, report, tokens } from "./documents.ts";
import { cssValue, tokensToCss } from "../../src/engine/tokens/css.ts";
import { defaultTokens } from "../../src/engine/tokens/default.ts";
import { resolveTokens, type TokenGroup } from "../../src/engine/tokens/dtcg.ts";
import { cpuTime } from "./cpu-time.ts";

suite("errors", () => {
  test("come all at once: three mistakes in three places are three errors", () => {
    const found = errors(
      validateReport({
        schemaVersion: 1,
        title: "x".repeat(LIMITS.title + 1),
        sections: [
          {
            blocks: [
              { type: "heading", text: "A", level: 9 },
              { type: "text", format: "markdown" },
            ],
          },
        ],
      }),
    );
    assert.deepEqual(brief(found), [
      "/title maxLength",
      "/sections/0/blocks/0/level maximum",
      "/sections/0/blocks/1/content required",
    ]);
  });

  test("give one error for an unknown block type, on its type", () => {
    const found = errors(validateReport(report({ type: "map", layers: [] })));
    assert.deepEqual(brief(found), ["/sections/0/blocks/0/type enum"]);
    assert.match(found[0]?.hint ?? "", /heading, text/);
  });

  test("give one error for an unknown schemaVersion", () => {
    const found = errors(
      validateReport({
        ...report({ type: "text", format: "markdown", content: "a" }),
        schemaVersion: 2,
      }),
    );
    assert.deepEqual(brief(found), ["/schemaVersion const"]);
  });
});

suite("fields", () => {
  test("name number among a key figure's fields when its number format comes as format", () => {
    const kpi = { type: "kpi", label: "Uptime", value: 1, format: { style: "percent" } };
    const found = errors(validateReport(report(kpi)));
    assert.deepEqual(brief(found), ["/sections/0/blocks/0/format additionalProperties"]);
    assert.match(found[0]?.hint ?? "", /\bnumber\b/);
  });

  test("name each missing and each unknown field", () => {
    const found = errors(validateRequest({ report: report(), colour: 1, font: 2 }));
    assert.deepEqual(brief(found), [
      "/schemaVersion required",
      "/colour additionalProperties",
      "/font additionalProperties",
    ]);
  });
});

suite("each error", () => {
  test("has a schema path into the published file and a hint", () => {
    const found = errors(
      validateRequest({
        schemaVersion: 1,
        report: report({ type: "heading" }, { type: "text", format: "markdown", content: 1 }),
        tokens: tokens({ a: { $type: "dimension", $value: { value: 1, unit: "em" } } }),
      }),
    );
    assert.ok(found.length >= 3);
    for (const error of found) {
      assert.match(error.schemaPath, /^(report|request|tokens)-1\.json#\//, error.path);
      assert.notEqual(error.hint, "", error.path);
    }
  });

  test("shows no value of the document", () => {
    const secret = "customer-4711-secret";
    const found = errors(
      validateRequest({
        schemaVersion: secret,
        report: report({ type: secret }, { type: "heading", text: secret, level: secret }),
        tokens: tokens({
          a: { $value: `${secret}<` },
          b: { $type: "color", $value: { hex: secret } },
        }),
      }),
    );
    assert.ok(found.length >= 5);
    assert.doesNotMatch(JSON.stringify(found), new RegExp(secret));
  });
});

suite("the default design", () => {
  test("passes the token schema and its checks", () => {
    assert.equal(validateTokens(tokens(defaultTokens)).valid, true);
  });

  test("with $extensions and $deprecated, as a design tool exports it, passes and renders the same", () => {
    const exported = JSON.parse(JSON.stringify(defaultTokens), (key, value: unknown) =>
      typeof value === "object" && value !== null && !Array.isArray(value) && key !== "$value"
        ? {
            ...value,
            $extensions: { "com.example.tool": { id: key } },
            $deprecated: key === "color",
          }
        : value,
    ) as TokenGroup;
    assert.equal(validateTokens(tokens(exported)).valid, true);
    assert.equal(tokensToCss(exported), tokensToCss(defaultTokens));
  });
});

/** Values that would end a style element, load a URL or close a CSS rule, in every place a design
 * can hold text. */
const HOSTILE = ["</style>", "url(https://attacker.example/x)", ";}", 'x"; } body { color: red'];

suite("hostile text in a design", () => {
  for (const text of HOSTILE) {
    test(`refuse ${text} wherever a design holds text`, () => {
      const trees = [
        { f: { $type: "fontFamily", $value: text } },
        { f: { $type: "fontFamily", $value: ["Inter", text] } },
        { f: { $value: text } },
        { d: { $type: "dimension", $value: { value: 1, unit: text } } },
        { d: { $type: "dimension", $value: { value: text, unit: "pt" } } },
        { c: { $type: "color", $value: { colorSpace: text, components: [0, 0, 0] } } },
        { c: { $type: "color", $value: { colorSpace: "srgb", components: [0, 0, 0], hex: text } } },
        { n: { $type: "number", $value: text } },
        { a: { $type: "number", $value: `{${text}}` } },
        { [text]: { $type: "number", $value: 1 } },
        { g: { $type: text, n: { $value: 1 } } },
      ];
      for (const tree of trees) {
        assert.equal(validateTokens(tokens(tree)).valid, false, JSON.stringify(tree));
      }
    });

    test(`keep ${text} out of CSS even past the schema`, () => {
      const tree: TokenGroup = { f: { $type: "fontFamily", $value: [text] } };
      assert.throws(() => tokensToCss(tree), /A font name is text of/);
    });
  }
});

suite("design token values", () => {
  test("a value of the wrong kind gets the hint of its type, not of an alias", () => {
    const found = errors(validateTokens(tokens({ w: { $type: "fontWeight", $value: "bold" } })));
    assert.deepEqual(brief(found), ["/tokens/w/$value type"]);
    assert.match(found[0]?.hint ?? "", /font weight/);
  });

  test("a font name in any script, with combining marks, passes and is quoted in CSS", () => {
    for (const name of ["Noto Sans Devanagari \u0926\u0947\u0935", "Caf\u0065\u0301 Sans"]) {
      const tree = { f: { $type: "fontFamily" as const, $value: name } };
      assert.equal(validateTokens(tokens(tree)).valid, true, name);
      assert.match(tokensToCss(tree), new RegExp(`--ps-f: ${JSON.stringify(name)};`));
    }
  });

  test("a font name of spaces or dots alone is refused", () => {
    for (const name of ["   ", "."]) {
      const found = validateTokens(tokens({ f: { $type: "fontFamily", $value: name } }));
      assert.equal(found.valid, false, JSON.stringify(name));
    }
  });

  test("become only typed CSS, for every value the schema allows", () => {
    const tree = {
      c: { $type: "color", $value: { colorSpace: "srgb", components: [1, 0.5, 0], alpha: 0.5 } },
      d: { $type: "dimension", $value: { value: 12.5, unit: "mm" } },
      f: { $type: "fontFamily", $value: ["Noto Sans CJK JP", "Source Sans 3", "sans-serif"] },
      w: { $type: "fontWeight", $value: 600 },
      n: { $type: "number", $value: 1.25 },
    };
    const result = validateTokens(tokens(tree));
    assert.ok(result.valid);
    const css = resolveTokens(result.value.tokens).map((token) => cssValue(token));
    // each value is built from numbers, a unit from a fixed list or quoted checked names
    const typed = [
      /^#[0-9a-f]{8}$/,
      /^\d+(\.\d+)?(px|rem|pt|mm)$/,
      /^("[\p{L}\p{N} _.-]+"|[a-z-]+)(, ("[\p{L}\p{N} _.-]+"|[a-z-]+))*$/u,
      /^\d+$/,
      /^\d+(\.\d+)?$/,
    ];
    assert.equal(css.length, typed.length);
    css.forEach((value, index) => {
      assert.match(value, typed[index] ?? /^$/);
    });
  });
});

suite("fields Pagestone ignores", () => {
  test("$extensions is an object of tool data, and $deprecated true or a text", () => {
    const token = (fields: object) => tokens({ a: { $type: "number", $value: 1, ...fields } });
    for (const fields of [{ $extensions: [] }, { $extensions: null }, { $deprecated: 1 }]) {
      assert.equal(validateTokens(token(fields)).valid, false, JSON.stringify(fields));
    }
    const long = { $extensions: { ["x".repeat(LIMITS.name + 1)]: 1 } };
    assert.equal(validateTokens(token(long)).valid, false);
  });

  test("their content reaches neither the prototype nor the stylesheet", () => {
    const tree = JSON.parse(
      `{ "a": { "$type": "number", "$value": 1, "$deprecated": "${HOSTILE[0] ?? ""}",
        "$extensions": { "__proto__": { "polluted": true }, "x": ${JSON.stringify(HOSTILE)} } } }`,
    ) as TokenGroup;
    assert.equal(validateTokens(tokens(tree)).valid, true);
    assert.equal(({} as { polluted?: boolean }).polluted, undefined);
    assert.equal(tokensToCss(tree), tokensToCss({ a: { $type: "number", $value: 1 } }));
  });
});

suite("design token trees", () => {
  test("a value that does not fit the type of its group is refused", () => {
    const tree = {
      g: { $type: "color", x: { $value: 3 } },
      // a number, but no weight: a weight starts at 1
      w: { $type: "fontWeight", x: { $value: 0.5 } },
    };
    assert.deepEqual(brief(errors(validateTokens(tokens(tree)))), [
      "/tokens/g/x typeMismatch",
      "/tokens/w/x typeMismatch",
    ]);
  });

  test("aliases that point nowhere, in a circle or to another type, all at once", () => {
    const tree = {
      n: { $type: "number", $value: 1 },
      missing: { $value: "{nowhere}" },
      also: { $value: "{missing}" },
      a: { $value: "{b}" },
      b: { $value: "{a}" },
      c: { $type: "color", $value: "{n}" },
      t: { $value: 1 },
    };
    assert.deepEqual(brief(errors(validateTokens(tokens(tree)))), [
      "/tokens/missing aliasMissing",
      "/tokens/a aliasCycle",
      "/tokens/c typeMismatch",
      "/tokens/t typeMissing",
    ]);
  });

  test("a name with a character CSS names cannot hold gets one error", () => {
    const found = errors(validateTokens(tokens({ "a b": { $type: "number", $value: 1 } })));
    assert.deepEqual(brief(found), ["/tokens/a b pattern"]);
  });

  test("the names every object has are all refused", () => {
    for (const name of Object.getOwnPropertyNames(Object.prototype)) {
      const tree = JSON.parse(`{ "${name}": { "$type": "number", "$value": 1 } }`) as unknown;
      assert.equal(validateTokens(tokens(tree)).valid, false, name);
    }
  });

  test("two names that become one CSS property are refused", () => {
    const tree = {
      a: { "b-c": { $type: "number", $value: 1 } },
      "a-b": { c: { $type: "number", $value: 2 } },
    };
    assert.deepEqual(brief(errors(validateTokens(tokens(tree)))), ["/tokens/a-b/c cssNameClash"]);
  });
});

// a design takes the place of the default design's tokens path by path, never by CSS property
suite("a design over the default design", () => {
  test("a token with the CSS property of a default token at another path is refused", () => {
    // `font.line.height.body` would replace `font.line-height.body` and print with no warning
    const tree = { font: { line: { height: { body: { $type: "number", $value: 4 } } } } };
    const result = errors(validateTokens(tokens(tree)));
    assert.deepEqual(brief(result), ["/tokens/font/line/height/body cssNameClash"]);
    assert.match(result[0]?.message ?? "", /font\.line-height\.body/);
    assert.match(result[0]?.hint ?? "", /Write it as font\.line-height\.body/);
  });

  test("beside the default token's own path, the clash is in the design and names it", () => {
    const tree = {
      font: {
        "line-height": { body: { $type: "number", $value: 1.6 } },
        line: { height: { body: { $type: "number", $value: 4 } } },
      },
    };
    const [clash, ...rest] = errors(validateTokens(tokens(tree)));
    assert.deepEqual(rest, []);
    assert.ok(clash !== undefined);
    assert.equal(clash.path, "/tokens/font/line/height/body");
    assert.match(clash.message, /and font\.line-height\.body both become/);
  });

  test("a token at the path of a default token takes its place without a clash", () => {
    const tree = { font: { "line-height": { body: { $type: "number", $value: 1.6 } } } };
    assert.equal(validateTokens(tokens(tree)).valid, true);
  });
});

suite("design token limits", () => {
  test("a design over the token limit is refused before its aliases are resolved", () => {
    const groups = Object.fromEntries(
      Array.from({ length: 11 }, (_, g) => [
        `g${String(g)}`,
        Object.fromEntries(
          Array.from({ length: 199 }, (_, t) => [`t${String(t)}`, { $type: "number", $value: t }]),
        ),
      ]),
    );
    assert.deepEqual(brief(errors(validateTokens(tokens(groups)))), ["/tokens maxTokens"]);
  });

  test("a chain of aliases as long as the limit allows resolves in linear time", () => {
    const tree: Record<string, unknown> = { t0: { $type: "number", $value: 1 } };
    for (let i = 1; i < 190; i++) tree[`t${String(i)}`] = { $value: `{t${String(i - 1)}}` };
    const { result, ms } = cpuTime(() => validateTokens(tokens(tree)));
    assert.equal(result.valid, true);
    assert.ok(ms < 1000);
  });

  test("groups nest at most LIMITS.tokenDepth levels", () => {
    const nest = (levels: number): unknown =>
      levels === 0 ? { $type: "number", $value: 1 } : { g: nest(levels - 1) };
    assert.equal(validateTokens(tokens(nest(LIMITS.tokenDepth))).valid, true);
    assert.equal(validateTokens(tokens(nest(LIMITS.tokenDepth + 1))).valid, false);
  });
});
