// The checks of named values: what a report declares against what it uses, and what a request gives
// against what its report declares. Every error comes at once, at its place, without a value.
import assert from "node:assert/strict";
import { test } from "node:test";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import type { NamedValue, RenderRequest } from "../../../src/engine/schema/types.ts";
import { declaredErrors, valueWarnings } from "../../../src/engine/values/check.ts";
import { checked, withValues } from "./request.ts";

const heading = (text: string) => ({ type: "heading", text });
const customer: NamedValue = { name: "customer", type: "text" };
const uptime: NamedValue = { name: "uptime", type: "number" };

test("a declared value that is not given fails at its name", () => {
  const request = withValues([customer], undefined, [heading("{{customer}}")]);
  assert.deepEqual(checked(request), ["value-missing /values/customer"]);
});

test("a value of another type than declared fails, whatever form it has", () => {
  const wrong: [NamedValue["type"], unknown][] = [
    ["number", "99,95"],
    ["number", ""],
    ["number", "1e3"],
    ["number", 1e300],
    ["date", "31.12.2026"],
    ["date", "2026-02-30"],
    ["date", 20261231],
    ["text", 5],
  ];
  for (const [type, value] of wrong) {
    const request = withValues([{ name: "x", type }], { x: value }, [heading("{{x}}")]);
    assert.deepEqual(checked(request), ["value-type /values/x"], `${type} ${String(value)}`);
  }
});

test("a value that is neither text nor number, a wrong name and a text too long fail in the schema", () => {
  const codes = (values: Record<string, unknown>) =>
    checked(withValues([customer], { customer: "a", ...values }, [heading("{{customer}}")]));
  assert.deepEqual(codes({ a: null }), ["anyOf /values/a"]);
  assert.deepEqual(codes({ "a b": "x" }), ["pattern /values/a b"]);
  assert.deepEqual(codes({ a: "x".repeat(10_001) }), ["maxLength /values/a"]);
});

test("a name such as constructor is no value that is there", () => {
  const declared: NamedValue[] = [{ name: "constructor", type: "text" }];
  const request = withValues(declared, {}, [heading("{{constructor}}")]);
  assert.deepEqual(checked(request), ["value-missing /values/constructor"]);
});

test("a placeholder for a value that is not declared fails at its text, each place once", () => {
  const blocks = [
    heading("{{customer}} {{custmer}} {{custmer}}"),
    { type: "text", format: "markdown", content: "**{{period}}**" },
    { type: "columns", columns: [{ blocks: [heading("{{inner}}")] }, { blocks: [] }] },
  ];
  assert.deepEqual(checked(withValues([customer], { customer: "a" }, blocks)), [
    "value-undeclared /report/sections/0/blocks/0/text",
    "value-undeclared /report/sections/0/blocks/1/content",
    "value-undeclared /report/sections/0/blocks/2/columns/0/blocks/0/text",
  ]);
});

test("a report without declared values keeps braces as text, but not as a key figure", () => {
  const text = withValues(undefined, undefined, [heading("{{ name }}")], { title: "{{ name }}" });
  assert.ok(!Array.isArray(checked(text)));
  const kpi = { type: "kpi", label: "a", value: "{{x}}", target: { value: "{{y}}", label: "b" } };
  assert.deepEqual(checked(withValues(undefined, undefined, [kpi])), [
    "value-undeclared /report/sections/0/blocks/0/value",
    "value-undeclared /report/sections/0/blocks/0/target/value",
  ]);
});

test("a key figure takes a decimal or one placeholder of a number, and no other text", () => {
  const kpi = (value: unknown) => [{ type: "kpi", label: "a", value }];
  const declared = [customer, uptime];
  const values = { customer: "5", uptime: 5 };
  const at = "/report/sections/0/blocks/0/value";
  assert.deepEqual(checked(withValues(declared, values, kpi("{{customer}}"))), [
    `value-type ${at}`,
  ]);
  for (const value of ["about {{uptime}}", "{{uptime}}%", "{{}}", "{uptime}", "1,5", ""]) {
    assert.deepEqual(checked(withValues(declared, values, kpi(value))), [`pattern ${at}`], value);
  }
  for (const value of ["{{uptime}}", "{{ uptime }}", "1.5", 1.5]) {
    assert.ok(!Array.isArray(checked(withValues(declared, values, kpi(value)))), String(value));
  }
});

test("a name twice, a format of another type and one that cannot be used fail", () => {
  const errors = (declared: unknown[]) =>
    checked(withValues(declared as NamedValue[], { a: 1 }, [heading("{{a}}")]));
  assert.deepEqual(
    errors([
      { name: "a", type: "number" },
      { name: "a", type: "number" },
    ]),
    ["duplicateName /report/values/1/name"],
  );
  assert.deepEqual(errors([{ name: "a", type: "text", number: {} }]), [
    "not /report/values/0/number",
  ]);
  assert.deepEqual(errors([{ name: "a", type: "number", date: {} }]), [
    "not /report/values/0/date",
  ]);
  assert.deepEqual(errors([{ name: "a", type: "number", number: { style: "currency" } }]), [
    "currency-invalid /report/values/0/number",
  ]);
});

test("a report is checked on its own, without any value", () => {
  const { report } = withValues([customer], undefined, [heading("{{custmer}}")]);
  const errors = declaredErrors(report as RenderRequest["report"]);
  assert.deepEqual(
    errors.map(({ code, path }) => [code, path]),
    [["value-undeclared", "/sections/0/blocks/0/text"]],
  );
});

test("a value given or declared and not used is a warning at its place", () => {
  const request = withValues([customer, uptime], { customer: "a", uptime: 1, extra: "b" }, [
    heading("{{customer}}"),
  ]);
  const valid = checked(request);
  assert.ok(!Array.isArray(valid));
  assert.deepEqual(
    valueWarnings(valid).map(({ code, path }) => [code, path]),
    [
      ["value-unused", "/values/extra"],
      ["value-unused", "/report/values/1"],
    ],
  );
});

test("no message holds a value, and a name only with namesInProblems", () => {
  const request = withValues([uptime], { uptime: "Zq7mkR" }, [heading("{{Nq3}}")]);
  const messages = (options: object) => {
    const result = validateRequest(request, options);
    return result.valid ? [] : result.errors.map(({ message, hint }) => `${message} ${hint}`);
  };
  assert.equal(messages({}).length, 2);
  assert.doesNotMatch(messages({}).join(), /Zq7mkR|uptime|Nq3/);
  const named = messages({ namesInProblems: true }).join();
  assert.match(named, /Value "Nq3"\..*Value "uptime"\./);
  assert.doesNotMatch(named, /Zq7mkR/);
});
