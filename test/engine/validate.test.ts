// Validation of what a caller sends: every error at once, each with its path, schema path and
// hint; no value of the document in an error; limits on nesting, size and error count; and design
// token values that cannot carry text into CSS.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { LIMITS } from "../../src/engine/schema/limits.ts";
import type { SchemaError } from "../../src/engine/schema/errors.ts";
import {
  validateReport,
  validateRequest,
  validateTokens,
} from "../../src/engine/schema/validate.ts";
import { cssValue, tokensToCss } from "../../src/engine/tokens/css.ts";
import { defaultTokens } from "../../src/engine/tokens/default.ts";
import { resolveTokens, type TokenGroup } from "../../src/engine/tokens/dtcg.ts";

/** The errors of a document that must fail. */
function errors(result: { valid: boolean; errors?: SchemaError[] }): SchemaError[] {
  assert.equal(result.valid, false);
  return result.errors ?? [];
}

const brief = (list: SchemaError[]) => list.map(({ path, code }) => `${path} ${code}`);

const report = (...blocks: unknown[]) => ({ schemaVersion: 1, sections: [{ blocks }] });
const tokens = (tree: unknown) => ({ schemaVersion: 1, tokens: tree });

suite("errors", () => {
  test("come all at once: three mistakes in three places are three errors", () => {
    const found = errors(
      validateReport({
        schemaVersion: 1,
        title: "x".repeat(LIMITS.title + 1),
        sections: [{ blocks: [{ type: "heading", text: "A", level: 9 }, { type: "text" }] }],
      }),
    );
    assert.deepEqual(brief(found), [
      "/title maxLength",
      "/sections/0/blocks/0/level maximum",
      "/sections/0/blocks/1 oneOf",
    ]);
  });

  test("give one error for an unknown block type, on its type", () => {
    const found = errors(validateReport(report({ type: "chart", series: [] })));
    assert.deepEqual(brief(found), ["/sections/0/blocks/0/type enum"]);
    assert.match(found[0]?.hint ?? "", /heading, text/);
  });

  test("give one error for an unknown schemaVersion", () => {
    const found = errors(
      validateReport({ ...report({ type: "text", markdown: "a" }), schemaVersion: 2 }),
    );
    assert.deepEqual(brief(found), ["/schemaVersion const"]);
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
        report: report({ type: "heading" }, { type: "text", markdown: 1 }),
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

suite("errors past the limit", () => {
  test("in a document as large as the limits allow come back as one error, quickly", () => {
    const blocks = Array.from({ length: LIMITS.blocks }, () => ({ type: "heading", level: 9 }));
    const sections = Array.from({ length: 100 }, () => ({ blocks }));
    const started = performance.now();
    const found = errors(validateReport({ schemaVersion: 1, sections }));
    assert.ok(performance.now() - started < 5000);
    assert.ok(["maxErrors", "moreErrors"].includes(found.at(-1)?.code ?? ""));
    assert.ok(found.length <= LIMITS.errors + 1);
  });

  test("are counted, not listed", () => {
    const blocks = Array.from({ length: LIMITS.errors + 50 }, () => ({ type: "heading" }));
    const found = errors(validateReport(report(...blocks)));
    assert.equal(found.length, LIMITS.errors + 1);
    assert.equal(found.at(-1)?.code, "moreErrors");
    assert.match(found.at(-1)?.message ?? "", /^50 more/);
  });
});

suite("unreadable documents", () => {
  test("a document nested deeper than the limit is refused before the schema, without recursion", () => {
    let deep: unknown = "end";
    for (let level = 0; level < 100_000; level++) deep = [deep];
    const found = errors(validateReport({ ...report(), sections: deep }));
    assert.deepEqual(
      found.map(({ code }) => code),
      ["maxDepth"],
    );
  });

  test("a number JSON.parse reads as Infinity is refused before the schema", () => {
    const tree = JSON.parse('{ "n": { "$type": "number", "$value": 1e999 } }') as unknown;
    assert.deepEqual(brief(errors(validateTokens(tokens(tree)))), ["/tokens/n/$value number"]);
  });

  test("text that is not well-formed Unicode is refused before the schema", () => {
    const found = errors(validateReport(report({ type: "heading", text: "a\ud800" })));
    assert.deepEqual(brief(found), ["/sections/0/blocks/0/text unicode"]);
    const key = JSON.parse('{ "schemaVersion": 1, "sections": [], "\\udc00": 1 }') as unknown;
    assert.deepEqual(brief(errors(validateReport(key))), [" unicode"]);
  });
});

suite("oversized documents", () => {
  test("lists, texts and objects larger than any schema allows are refused unread", () => {
    const sections = Array.from({ length: 100_000 }, () => 1);
    assert.deepEqual(brief(errors(validateReport({ schemaVersion: 1, sections }))), [
      "/sections maxSize",
    ]);
    const title = "x".repeat(LIMITS.text + LIMITS.address);
    assert.deepEqual(brief(errors(validateReport({ schemaVersion: 1, title, sections: [] }))), [
      "/title maxSize",
    ]);
  });

  test("a field name no schema has is refused before it reaches a path", () => {
    for (const name of ["x".repeat(LIMITS.name + 1), "a\nb", "\u001b[31m"]) {
      const found = errors(validateReport({ schemaVersion: 1, sections: [{ [name]: 1 }] }));
      assert.deepEqual(brief(found), ["/sections/0 fieldName"]);
    }
  });
});

/** Values that would end a style element, load a URL or close a CSS rule, in every place a design
 * can hold text. */
const HOSTILE = ["</style>", "url(https://attacker.example/x)", ";}", 'x"; } body { color: red'];

suite("the default design", () => {
  test("passes the token schema and its checks", () => {
    assert.equal(validateTokens(tokens(defaultTokens)).valid, true);
  });
});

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
      assert.throws(() => tokensToCss(tree), /A font name holds a character CSS would read/);
    });
  }
});

suite("design token values", () => {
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

suite("design token trees", () => {
  test("a value that does not fit the type of its group is refused", () => {
    const tree = {
      g: { $type: "color", x: { $value: 3 } },
      w: { $type: "fontWeight", x: { $value: 5000 } },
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
    const started = performance.now();
    assert.equal(validateTokens(tokens(tree)).valid, true);
    assert.ok(performance.now() - started < 1000);
  });

  test("groups nest at most LIMITS.tokenDepth levels", () => {
    const nest = (levels: number): unknown =>
      levels === 0 ? { $type: "number", $value: 1 } : { g: nest(levels - 1) };
    assert.equal(validateTokens(tokens(nest(LIMITS.tokenDepth))).valid, true);
    assert.equal(validateTokens(tokens(nest(LIMITS.tokenDepth + 1))).valid, false);
  });
});
