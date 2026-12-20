// Validation of what a caller sends: every error at once, each with its path, schema path and
// hint; no value of the document in an error. The design's tokens: validate-tokens.test.ts.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { LIMITS } from "../../src/engine/schema/limits.ts";
import { validateReport, validateRequest } from "../../src/engine/schema/validate.ts";
import { brief, errors, report, tokens } from "./documents.ts";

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
