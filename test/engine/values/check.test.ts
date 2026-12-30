// The checks of named values: what a report declares against what it uses, and what a request gives
// against what its report declares. Every error comes at once, at its place, without a value.
import assert from "node:assert/strict";
import { test } from "node:test";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import type { NamedValue, RenderRequest } from "../../../src/engine/schema/types.ts";
import { LIMITS } from "../../../src/engine/schema/limits.ts";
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

test("a pair with a number or a date format takes a value of that type", () => {
  const declared = [customer, uptime, { name: "day", type: "date" } as const];
  const values = { customer: "5", uptime: 5, day: "2026-12-31" };
  const pair = (value: string, format: object) => [
    { type: "keyvalue", items: [{ label: "a", value, ...format }] },
  ];
  const wrong = ["value-type /report/sections/0/blocks/0/items/0/value"];
  for (const [name, format, expected] of [
    ["customer", { number: {} }, wrong],
    ["day", { number: {} }, wrong],
    ["uptime", { date: {} }, wrong],
    ["uptime", { number: {} }, undefined],
    ["day", { date: {} }, undefined],
    ["customer", {}, undefined],
  ] as const) {
    const result = checked(withValues([...declared], values, pair(`{{${name}}}`, format)));
    assert.deepEqual(Array.isArray(result) ? result : undefined, expected, name);
  }
});

test("a text with very many undeclared names gives the first errors and a true count", () => {
  const content = Array.from({ length: 200_000 }, (_, index) => `{{n${String(index)}}}`).join("");
  const result = validateRequest(
    withValues([customer], { customer: "a" }, [{ type: "text", format: "markdown", content }]),
  );
  assert.ok(!result.valid);
  assert.equal(result.errors.length, LIMITS.errors + 1);
  // the declared value is given, so the names are all there is
  const rest = String(200_000 - LIMITS.errors);
  assert.equal(result.errors.at(-1)?.message, `${rest} more errors are not shown.`);
});

test("braces that hold no name of a value are a warning, once for each text", () => {
  const texts = { a: "{{customer}}", b: "{{Käufer}}" };
  const blocks = [
    heading("{{customer}} {{{customer}}} {{\n customer\r\n}} {a} {{ {b}"),
    heading("{{ customer name }} {{customer.name}} {{ c | upper }} {{}} {{\n\ncustomer}}"),
    { type: "text", format: "html", content: { value: "customer", texts } },
    { type: "diagram", format: "mermaid", content: "flowchart LR\n a{{first step}}" },
  ];
  const warnings = (declared: NamedValue[] | undefined, options = {}) => {
    const valid = checked(withValues(declared, declared && { customer: "a" }, blocks));
    assert.ok(!Array.isArray(valid));
    return valueWarnings(valid, options);
  };
  const found = warnings([customer]);
  assert.deepEqual(
    found.map(({ code, path }) => `${code} ${path ?? ""}`),
    [
      "value-placeholder-invalid /report/sections/0/blocks/1/text",
      "value-placeholder-invalid /report/sections/0/blocks/2/content/texts/b",
    ],
  );
  assert.match(found[0]?.message ?? "", / 5 times /);
  assert.doesNotMatch(JSON.stringify(found), /name \}|upper|K.ufer/);
  assert.match(
    warnings([customer], { namesInProblems: true })[1]?.message ?? "",
    / Found "\{\{Käufer\}\}"\.$/,
  );
});

test("a report is checked on its own, without any value", () => {
  const { report } = withValues([customer], undefined, [heading("{{custmer}}")]);
  const errors: string[][] = [];
  declaredErrors(report as RenderRequest["report"], {}, ({ code, path }) => {
    errors.push([code, path]);
  });
  assert.deepEqual(errors, [["value-undeclared", "/sections/0/blocks/0/text"]]);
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
