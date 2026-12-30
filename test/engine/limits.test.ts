// What validation does with documents too large, too deep or too broken to check in full.
import assert from "node:assert/strict";
import { mock, suite, test } from "node:test";
import { DATA_LIMITS } from "../../src/engine/data/limits.ts";
import { parseRequest } from "../../src/engine/schema/parse.ts";
import { LIMITS } from "../../src/engine/schema/limits.ts";
import { SCHEMAS } from "../../src/engine/schema/schemas.ts";
import { LARGEST } from "../../src/engine/schema/readable.ts";
import {
  validateReport,
  validateRequest,
  validateTokens,
} from "../../src/engine/schema/validate.ts";
import { brief, errors, report, tokens } from "./documents.ts";
import { cpuTime } from "./cpu-time.ts";

suite("errors past the limit", () => {
  test("too many to list, inside the value limit, come back as one error", () => {
    // a token value of no type fails once per token type; past about 100,000 such failures the
    // validator cannot gather them. A report picks one schema per block by its type, so its
    // failures grow with the document, not with the number of block types.
    const group = Object.fromEntries(
      Array.from({ length: LIMITS.tokensPerGroup - 1 }, (_, i) => [
        `t${String(i)}`,
        { $value: {} },
      ]),
    );
    const tree = Object.fromEntries(Array.from({ length: 48 }, (_, i) => [`g${String(i)}`, group]));
    assert.deepEqual(brief(errors(validateTokens(tokens(tree)))), [" maxErrors"]);
    const blocks = Array.from({ length: LIMITS.blocks }, () => ({}));
    const sections = Array.from({ length: 28 }, () => ({ blocks }));
    const found = errors(validateReport({ schemaVersion: 1, sections }));
    assert.equal(found.length, LIMITS.errors + 1);
    assert.equal(found.at(-1)?.code, "moreErrors");
  });

  test("in a document of as many values as the limit allows are counted, quickly", () => {
    // a heading with a wrong level is three values: the block, its type and its level
    const blocks = Array.from({ length: LIMITS.blocks }, () => ({ type: "heading", level: 9 }));
    const count = Math.floor(LIMITS.values / (3 * LIMITS.blocks + 2)) - 1;
    const sections = Array.from({ length: count }, () => ({ blocks }));
    const { result: found, ms } = cpuTime(() =>
      errors(validateReport({ schemaVersion: 1, sections })),
    );
    assert.ok(ms < 5000);
    assert.equal(found.at(-1)?.code, "moreErrors");
    assert.equal(found.length, LIMITS.errors + 1);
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
  test("a document of more values than the limit is refused unread", () => {
    const blocks = Array.from({ length: LIMITS.blocks }, () => ({ type: "heading", text: "a" }));
    const sections = Array.from({ length: LIMITS.sections }, () => ({ blocks }));
    const { result, ms } = cpuTime(() => errors(validateReport({ schemaVersion: 1, sections })));
    assert.deepEqual(brief(result), [" maxValues"]);
    assert.ok(ms < 1000);
  });

  test("a text of the longest length in characters is not refused for its UTF-16 length", () => {
    const text = "\u{1F600}".repeat(LIMITS.text);
    assert.equal(
      validateReport(report({ type: "text", format: "markdown", content: text })).valid,
      true,
    );
  });

  test("lists, texts and objects larger than any schema allows are refused unread", () => {
    const sections = Array.from({ length: 100_000 }, () => 1);
    assert.deepEqual(brief(errors(validateReport({ schemaVersion: 1, sections }))), [
      "/sections maxSize",
    ]);
    const title = "x".repeat(LARGEST.text + 1);
    assert.deepEqual(brief(errors(validateReport({ schemaVersion: 1, title, sections: [] }))), [
      "/title maxSize",
    ]);
  });

  test("a field name no schema has is refused before it reaches a path", () => {
    for (const name of [
      "x".repeat(LIMITS.name + 1),
      "a\nb",
      "\u001b[31m",
      "a\u202eb",
      "a\u2028b",
    ]) {
      const found = errors(validateReport({ schemaVersion: 1, sections: [{ [name]: 1 }] }));
      assert.deepEqual(brief(found), ["/sections/0 fieldName"]);
    }
  });
});

suite("a part larger than any part of a document may be", () => {
  test("a part too large names the limit, and inside a pivot's view says that it holds there too", () => {
    const refused = (part: unknown) => {
      const block = { type: "pivot", data: "orders", view: { filters: [part] } };
      const [first, ...rest] = errors(validateReport(report(block)));
      assert.ok(first !== undefined && rest.length === 0);
      assert.match(first.hint, /inside a pivot's view/);
      return first;
    };
    const list = refused({ field: "Region", items: Array.from({ length: 1500 }, () => "a") });
    assert.equal(list.path, "/sections/0/blocks/0/view/filters/0/items");
    assert.match(list.message, new RegExp(`more than ${String(LARGEST.list)} items`));
    const fields = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`f${String(i)}`, 1]));
    assert.match(refused(fields).message, new RegExp(`more than ${String(LARGEST.fields)} fields`));
    const text = refused("x".repeat(LARGEST.text + 1));
    assert.match(text.message, new RegExp(`more than ${String(LARGEST.text)} UTF-16 units`));
  });

  test("the hint of a pivot's view stands in a request's report and in a columns block, and nowhere else", () => {
    const items = Array.from({ length: LARGEST.list + 1 }, () => "a");
    const pivot = { type: "pivot", data: "orders", view: { filters: [{ field: "R", items }] } };
    const columns = { type: "columns", columns: [{ blocks: [] }, { blocks: [pivot] }] };
    const request = { schemaVersion: 1, report: report(columns), data: [] };
    const [nested] = errors(validateRequest(request));
    assert.ok(nested !== undefined);
    assert.equal(
      nested.path,
      "/report/sections/0/blocks/0/columns/1/blocks/0/view/filters/0/items",
    );
    assert.match(nested.hint, /inside a pivot's view/);
    for (const elsewhere of [
      { schemaVersion: 1, sections: Array.from({ length: LARGEST.list + 1 }, () => 1) },
      report({ type: "table", data: "orders", $extensions: { view: { items } } }),
    ]) {
      const [error] = errors(validateReport(elsewhere));
      assert.ok(error !== undefined);
      assert.equal(error.code, "maxSize");
      assert.doesNotMatch(error.hint, /view/);
    }
  });
});

suite("the bounds of the pre-check", () => {
  test("a block's content and a cover's logo reach the schema at any length; any other text keeps its bound", () => {
    // the renderer limits a picture by the operator's setting, so the schema has no length for it
    const long = "!".repeat(LARGEST.text + 1);
    const picture = { mediaType: "image/png", content: long, alt: "" };
    const codes = (report: unknown) => errors(validateReport(report)).map((error) => error.code);
    const image = { type: "image", ...picture };
    assert.deepEqual(codes({ schemaVersion: 1, sections: [{ blocks: [image] }] }), ["pattern"]);
    const cover = { type: "cover", title: "Q4", logo: picture };
    assert.deepEqual(codes({ schemaVersion: 1, sections: [{ blocks: [cover] }] }), ["pattern"]);
    const svg = { type: "svg", content: "x".repeat(LARGEST.text + 1), alt: "" };
    assert.ok(validateReport({ schemaVersion: 1, sections: [{ blocks: [svg] }] }).valid);
    assert.deepEqual(codes({ schemaVersion: 1, title: long, sections: [] }), ["maxSize"]);
    // a text block's own limit refuses a long text
    const text = { type: "text", format: "markdown", content: long };
    assert.deepEqual(codes({ schemaVersion: 1, sections: [{ blocks: [text] }] }), ["maxLength"]);
  });

  test("no schema allows a list, a text or an object larger than the pre-check does", () => {
    const most = {
      maxItems: LARGEST.list,
      maxLength: LARGEST.text / 2,
      maxProperties: LARGEST.fields,
    };
    const stack: unknown[] = Object.values(SCHEMAS);
    for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
      if (typeof node !== "object" || node === null) continue;
      for (const [key, bound] of Object.entries(most)) {
        const value: unknown = (node as Record<string, unknown>)[key];
        if (typeof value !== "number") continue;
        assert.ok(value <= bound, `${key} ${String(value)}`);
      }
      stack.push(...(Object.values(node) as unknown[]));
    }
  });

  test("a table shows as many columns as a data set may have by default, which the operator may raise", () => {
    // the schema's bound stays when the operator raises limits.data.columns: a page holds far fewer
    assert.equal(LIMITS.columns, DATA_LIMITS.columns);
  });
});

suite("text too deep or with too many values to parse", () => {
  /** The codes parseRequest answers `text` with, and how often it ran JSON.parse. */
  function parsed(text: string): { codes: string[]; parses: number } {
    const parse = mock.method(JSON, "parse");
    try {
      const result = parseRequest(new TextEncoder().encode(text));
      const codes = "errors" in result ? result.errors.map(({ code }) => code) : [];
      return {
        codes: "request" in result ? [] : [result.code, ...codes],
        parses: parse.mock.callCount(),
      };
    } finally {
      parse.mock.restore();
    }
  }

  test("is refused before JSON.parse builds it", () => {
    // JSON.parse needs seconds for megabytes of brackets, on the thread that serves every caller
    assert.deepEqual(parsed("[".repeat(10_000_000)), {
      codes: ["request-invalid", "maxDepth"],
      parses: 0,
    });
    const lists = `[${"[],".repeat(LIMITS.values)}[]]`;
    assert.deepEqual(parsed(lists), { codes: ["request-invalid", "maxValues"], parses: 0 });
    const numbers = `[${"0,".repeat(LIMITS.values)}0]`;
    assert.deepEqual(parsed(numbers), { codes: ["request-invalid", "maxValues"], parses: 0 });
  });

  test("within the limits, or in strings, is parsed and checked as before", () => {
    const deepest = `${"[".repeat(LIMITS.depth)}${"]".repeat(LIMITS.depth)}`;
    assert.equal(parsed(deepest).parses, 1);
    assert.equal(parsed("[".repeat(LIMITS.depth + 1)).parses, 0);
    // brackets and commas in a data set's content are text, not values
    const content = `${"[".repeat(1000)}${",".repeat(LIMITS.values)}"\\"`;
    const request = {
      schemaVersion: 1,
      report: { schemaVersion: 1, sections: [{ blocks: [{ type: "table", data: "d" }] }] },
      data: [{ name: "d", format: "csv", content }],
    };
    assert.deepEqual(parsed(JSON.stringify(request)), { codes: [], parses: 1 });
  });
});
