// Named values in a report: every place that takes one, their formats, and the limits after filling.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PRINT_BUDGET } from "../../../src/engine/budget.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { NamedValue } from "../../../src/engine/schema/types.ts";
import { fillRequest, FilledReportError } from "../../../src/engine/values/fill.ts";
import { blocksOf, checked, PERCENT, textBlocks, withValues } from "./request.ts";

const GERMAN = resolveLocale({ tag: "de-DE" });

function filled(...given: Parameters<typeof withValues>) {
  const request = checked(withValues(...given));
  assert.ok(!Array.isArray(request), JSON.stringify(request));
  return fillRequest(request, GERMAN).request;
}

const X: NamedValue[] = [{ name: "x", type: "text" }];

test("a report that declares no values is the same object, whatever braces it holds", () => {
  const request = checked(withValues(undefined, undefined, [{ type: "heading", text: "{{ x }}" }]));
  assert.ok(!Array.isArray(request));
  assert.equal(fillRequest(request, GERMAN).request, request);
});

test("every text a report prints takes a value, and what is no text stays", () => {
  const T = "{{x}}";
  const report = (T: string) => ({ title: T, sections: [{ title: T, blocks: textBlocks(T) }] });
  const request = {
    ...withValues(X, { x: "<b>{{x}}</b>" }, []),
    report: { schemaVersion: 1, values: X, ...report(T) },
    data: [{ name: "d", format: "csv", content: "a\n1\n" }],
  };
  const valid = checked(request);
  assert.ok(!Array.isArray(valid), JSON.stringify(valid));
  const { report: result } = fillRequest(valid, GERMAN).request;
  assert.deepEqual(result, { schemaVersion: 1, values: X, ...report("<b>{{x}}</b>") });
});

const declared: NamedValue[] = [
  { name: "up", type: "number", number: PERCENT },
  { name: "plain", type: "number" },
  { name: "day", type: "date", date: { style: "long" } },
];
const values = { up: "99.87", plain: 1234.5, day: "2026-12-31" };

test("print in a text in the locale and the declared format", () => {
  const text = "{{up}} {{plain}} {{day}}";
  const [heading] = blocksOf(filled(declared, values, [{ type: "heading", text }]));
  assert.deepEqual(heading, {
    type: "heading",
    text: "99,87\u00a0% 1.234,5 31. Dezember 2026",
  });
});

test("a chart's target keeps its number; the chart's format wins over the value's", () => {
  const data = [{ name: "d", format: "csv", content: "a,b\n1,2\n" }];
  const chart = (number?: object) => {
    const target = { value: "{{up}}", label: "SLA" };
    const series = [{ column: "b" }];
    const block = { type: "chart", chart: "line", data: "d", category: "a", series, target };
    const request = withValues(declared, values, [{ ...block, ...(number && { number }) }]);
    const valid = checked({ ...request, data });
    assert.ok(!Array.isArray(valid), JSON.stringify(valid));
    const [filledBlock] = blocksOf(fillRequest(valid, GERMAN).request);
    assert.ok(filledBlock?.type === "chart");
    return [filledBlock.target, filledBlock.number];
  };
  const target = { value: "99.87", label: "SLA" };
  assert.deepEqual(chart(), [target, PERCENT]);
  const whole = { style: "percent", digits: 0 };
  assert.deepEqual(chart(whole), [target, whole]);
});

test("a key figure keeps its numbers; its own format wins, then the value's, then the target's", () => {
  const kpi = (value: string, target: string, number?: object) => {
    const block = { type: "kpi", label: "a", value, target: { value: target, label: "b" } };
    return blocksOf(filled(declared, values, [{ ...block, ...(number && { number }) }]))[0];
  };
  const target = (value: unknown) => ({ value, label: "b" });
  const base = { type: "kpi", label: "a" };
  assert.deepEqual(kpi("{{up}}", "{{plain}}"), {
    ...{ ...base, value: "99.87", target: target(1234.5) },
    number: PERCENT,
  });
  assert.deepEqual(kpi("1", "{{up}}"), {
    ...{ ...base, value: "1", target: target("99.87") },
    number: PERCENT,
  });
  assert.deepEqual(kpi("{{up}}", "1", { digits: 0 }), {
    ...{ ...base, value: "99.87", target: target("1") },
    number: { digits: 0 },
  });
});

test("a pair with a format of its own reads the value as it was sent", () => {
  const items = [
    { label: "a", value: "{{up}}", number: { digits: 1 } },
    { label: "b", value: "{{day}}", date: { style: "short" } },
    { label: "c", value: "{{up}}" },
  ];
  assert.deepEqual(blocksOf(filled(declared, values, [{ type: "keyvalue", items }]))[0], {
    type: "keyvalue",
    items: [
      { ...items[0], value: "99.87" },
      { ...items[1], value: "2026-12-31" },
      { ...items[2], value: "99,87\u00a0%" },
    ],
  });
});

const codesOf = (x: string, text: string) => {
  try {
    filled(X, { x }, [{ type: "heading", text }]);
  } catch (error) {
    assert.ok(error instanceof FilledReportError);
    return error.errors.map(({ code, path }) => `${code} ${path}`);
  }
  return [];
};
const at = "/report/sections/0/blocks/0/text";

test("a text over its limit, or empty where it may not be, fails at its place", () => {
  assert.deepEqual(codesOf("x".repeat(500), "{{x}}"), []);
  assert.deepEqual(codesOf("x".repeat(500), "{{x}}."), [`maxLength ${at}`]);
  assert.deepEqual(codesOf("", "{{x}}"), [`minLength ${at}`]);
});

test("many placeholders of a long value stop at the limit", () => {
  const blocks = Array.from({ length: 1000 }, () => ({
    type: "heading",
    text: "{{x}}".repeat(100),
  }));
  const request = checked(withValues(X, { x: "x".repeat(10_000) }, blocks));
  assert.ok(!Array.isArray(request));
  // filled whole, they would hold a billion characters, more than a string may have
  assert.throws(() => fillRequest(request, GERMAN), { code: "report-too-large" });
  const [first] = blocks;
  const one = checked(withValues(X, { x: "x".repeat(10_000) }, [first]));
  assert.ok(!Array.isArray(one));
  assert.throws(() => fillRequest(one, GERMAN), FilledReportError);
});

test("the texts that take values have the limit of the print budget together", () => {
  const blocks = Array.from({ length: 10 }, () => ({ type: "heading", text: "{{x}}" }));
  const valid = checked(withValues([{ name: "x", type: "text" }], { x: "x".repeat(400) }, blocks));
  assert.ok(!Array.isArray(valid));
  const budget = (totalOtherTextBytes: number) => ({ ...PRINT_BUDGET, totalOtherTextBytes });
  assert.throws(() => fillRequest(valid, GERMAN, budget(3_999)), {
    code: "report-too-large",
    counted: 4_000,
    path: "/sections/0/blocks/9/text",
  });
  assert.ok(fillRequest(valid, GERMAN, budget(4_000)).values);
});
