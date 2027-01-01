// Named values through the one path every interface takes: the blocks and the document hold them, a
// value nobody uses warns, and a report over its limits once filled is told as an invalid request.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRender, describeError, renderPdf } from "../../../src/engine/index.ts";
import type { NamedValue } from "../../../src/engine/schema/types.ts";
import { checked, PERCENT, withValues } from "./request.ts";

const declared: NamedValue[] = [
  { name: "customer", type: "text" },
  { name: "uptime", type: "number", number: PERCENT },
];
const blocks = [
  { type: "kpi", label: "Up", value: "{{uptime}}", target: { value: 99.9, label: "Target" } },
  { type: "text", format: "markdown", content: "**{{customer}}**: {{uptime}}" },
];

function request(customer: string, extra: object = {}) {
  const values = { customer, uptime: "99.87", ...extra };
  const valid = checked(withValues(declared, values, blocks, { title: "SLA {{customer}}" }));
  assert.ok(!Array.isArray(valid), JSON.stringify(valid));
  return { ...valid, locale: { tag: "de-DE" } };
}

test("the printed document holds the values, its title included", async () => {
  let printed = { html: "", title: "" };
  const engine = {
    print: (html: string, { title = "" }: { title?: string }) => {
      printed = { html, title };
      return Promise.resolve(new Uint8Array());
    },
    start: () => Promise.resolve(),
    close: () => Promise.resolve(),
  };
  await renderPdf(request("<A> & {{uptime}}"), { engine });
  assert.equal(printed.title, "SLA <A> & {{uptime}}");
  assert.match(printed.html, /ps-kpi-missed.*99,87\u00a0%.*Target 99,90\u00a0%.*\u22120,03/s);
  assert.match(
    printed.html,
    /<strong>&lt;A&gt; &amp; \{\{uptime\}\}<\/strong>: 99,87(?:\u00a0|&nbsp;)%/,
  );
});

test("a value nobody uses is a warning, and fails a render that fails on warnings", async () => {
  const warnings = await checkRender(request("A", { extra: 1 }), {});
  assert.deepEqual(
    warnings.map(({ code, path }) => [code, path]),
    [["value-unused", "/values/extra"]],
  );
  await assert.rejects(checkRender(request("A", { extra: 1 }), { failOn: "warning" }), {
    code: "render-warnings",
  });
});

test("a text over its limit once filled is told as request-invalid, without the value", async () => {
  const error: unknown = await checkRender(request("Zq7mkR".repeat(100)), {}).catch(
    (caught: unknown) => caught,
  );
  const problem = describeError(error);
  assert.equal(problem?.code, "request-invalid");
  assert.deepEqual(
    problem.errors?.map(({ code, path }) => [code, path]),
    [["maxLength", "/report/title"]],
  );
  assert.doesNotMatch(JSON.stringify(problem), /Zq7mkR/);
});
