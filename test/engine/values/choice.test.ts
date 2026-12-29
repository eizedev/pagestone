// A text block with several finished texts: a named value picks the one that prints, and a value
// without a text fails instead of leaving a gap.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRender, renderPdf } from "../../../src/engine/index.ts";
import type { NamedValue } from "../../../src/engine/schema/types.ts";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import { checked, withValues } from "./request.ts";

const declared: NamedValue[] = [
  { name: "status", type: "text" },
  { name: "month", type: "text" },
];
const texts = { met: "Met in **{{month}}**.", missed: "Missed in {{month}}.", quiet: "" };
const choice = (content: object = {}) => [
  { type: "text", format: "markdown", content: { value: "status", texts, ...content } },
];
const request = (status: unknown, blocks: unknown[] = choice(), values = declared) =>
  withValues(values, { status, month: "May" }, blocks);
const at = "/report/sections/0/blocks/0/content";

async function printed(status: string): Promise<string> {
  const valid = checked(request(status));
  assert.ok(!Array.isArray(valid), JSON.stringify(valid));
  let document = "";
  await renderPdf(valid, {
    engine: {
      start: () => Promise.resolve(),
      close: () => Promise.resolve(),
      print: (html: string) => {
        document = html;
        return Promise.resolve(new Uint8Array());
      },
    },
  });
  return /<div class="ps-text">(.*?)<\/div>/s.exec(document)?.[1]?.trim() ?? "none";
}

test("each value prints its own text, with the values in it", async () => {
  assert.equal(await printed("met"), "<p>Met in <strong>May</strong>.</p>");
  assert.equal(await printed("missed"), "<p>Missed in May.</p>");
  assert.equal(await printed("quiet"), "");
});

test("a value without a text fails at the block, whatever it is called", () => {
  for (const status of ["late", "Met", "met ", "", "toString", "__proto__"]) {
    assert.deepEqual(checked(request(status)), [`text-choice-missing ${at}`], status);
  }
});

test("the message names no value, and the name of the value only with namesInProblems", () => {
  const message = (options: object) => {
    const result = validateRequest(request("Zq7mkR"), options);
    return result.valid ? "" : result.errors.map((error) => error.message + error.hint).join();
  };
  assert.doesNotMatch(message({}), /Zq7mkR|status/);
  assert.match(message({ namesInProblems: true }), /Value "status"\./);
  assert.doesNotMatch(message({ namesInProblems: true }), /Zq7mkR/);
});

test("the value that picks is declared, as a text, also in a report that declares none", () => {
  const number: NamedValue[] = [{ name: "status", type: "number" }];
  assert.deepEqual(checked(request(1, choice({ texts: { 1: "a" } }), number)), [
    `value-type ${at}/value`,
  ]);
  assert.deepEqual(checked(withValues(undefined, undefined, choice())), [
    `value-undeclared ${at}/value`,
  ]);
});

test("a placeholder no value is declared for fails in every text, not only in the one that prints", () => {
  const content = { texts: { met: "{{month}}", "a/b": "{{mnth}}" } };
  assert.deepEqual(checked(request("met", choice(content))), [`value-undeclared ${at}/texts/a~1b`]);
});

test("a value only another text uses is used", async () => {
  const content = { texts: { met: "Met.", missed: "{{month}}" } };
  const valid = checked(request("met", choice(content)));
  assert.ok(!Array.isArray(valid), JSON.stringify(valid));
  assert.deepEqual(await checkRender(valid, {}), []);
});

test("content that is neither a text nor a choice says what is wrong with it", () => {
  const codes = (content: unknown) =>
    checked(request("met", [{ type: "text", format: "markdown", content }], declared.slice(0, 1)));
  for (const wrong of [5, null, ["a"]]) assert.deepEqual(codes(wrong), [`type ${at}`]);
  assert.deepEqual(codes({ value: "status" }), [`required ${at}/texts`]);
  assert.deepEqual(codes({ value: "status", texts: {} }), [`minProperties ${at}/texts`]);
  assert.deepEqual(codes({ value: "status", texts: { met: 1 } }), [`type ${at}/texts/met`]);
  assert.deepEqual(codes({ value: "status", texts, else: "a" }), [
    `additionalProperties ${at}/else`,
  ]);
});
