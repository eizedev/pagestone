// A template sent with a request as content, as the callers of a server see it: REST and MCP print and
// refuse it alike, it goes with a report on the server, and no caller gets another one's look.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  accent,
  accentOf,
  colour,
  designOf,
  PLAIN,
  points,
  printed,
} from "../engine/operator-design.ts";
import { monthly, NAMED, reportFolder } from "../engine/reports/own.ts";
import { templateFolder } from "../engine/templates/own.ts";
import { call, httpClient } from "../mcp/client.ts";
import { waitFor } from "../wait.ts";
import { FAKE_PDF, postJson, problemOf, started } from "./helpers.ts";

const sent = (...components: number[]) => ({ extends: "company", design: accent(...components) });

/** A design whose first series colour and node fill come from a colour of its own. */
const fromBrand = { $type: "color", $value: "{color.brand}" };
const BRANDED = designOf({
  color: { brand: colour(0, 0, 1), chart: { 1: fromBrand }, surface: { subtle: fromBrand } },
});

/** A server with the blue template `company`, and the accent of each document it printed. */
async function serving(t: TestContext) {
  const templates = templateFolder({
    company: { "design.json": JSON.stringify(accent(0, 0, 1)) },
    branded: { "design.json": JSON.stringify(BRANDED) },
  });
  const reports = reportFolder({ "monthly-sla.json": { ...monthly(), template: "sla" } });
  const running = await started({
    PAGESTONE_TEMPLATES_DIR: templates.dir,
    PAGESTONE_REPORTS_DIR: reports.dir,
    PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "3",
  });
  t.after(async () => {
    await running.server.close();
    templates.remove();
    reports.remove();
  });
  const documents: string[] = [];
  running.engine.print = (html) => {
    documents.push(html);
    // the accent goes back with the PDF, so each caller can see whose look it got
    return Promise.resolve(Buffer.concat([FAKE_PDF, Buffer.from(accentOf(html) ?? "")]));
  };
  const look = async (request: unknown) => {
    const response = await postJson(running.server, "/v1/render", request);
    assert.equal(response.status, 200, response.ok ? "" : await response.text());
    return (await response.text()).slice(FAKE_PDF.length);
  };
  return { server: running.server, documents, look };
}

test("render, job and MCP print it alike, and refuse it alike", async (t) => {
  const { server, documents, look } = await serving(t);
  const request = { ...PLAIN, template: sent(1, 0, 0) };
  await look(request);
  assert.equal((await postJson(server, "/v1/jobs", request)).status, 202);
  await waitFor("the job's print", () => documents.length === 2);
  const client = await httpClient(new URL("/mcp", server.url), "modern");
  t.after(() => client.close());
  const made = await call(client, "render_report", { request });
  assert.equal(made.isError, false, made.text);
  assert.equal(accentOf(documents[0] ?? ""), printed(1, 0, 0));
  assert.equal(new Set(documents).size, 1);
  assert.equal(documents.length, 3);

  const wrong = { ...PLAIN, template: { extends: "nobody", design: accent(1, 0, 0) } };
  for (const route of ["/v1/render", "/v1/validate", "/v1/jobs"]) {
    const answer = await postJson(server, route, wrong);
    assert.equal(answer.status, 422, route);
    const { errors } = (await answer.json()) as { errors: { path: string; code: string }[] };
    assert.deepEqual(
      errors.map(({ path, code }) => [path, code]),
      [["/template/extends", "template-unknown"]],
      route,
    );
  }
  const refused = await call(client, "render_report", { request: wrong });
  assert.ok(refused.isError);
  assert.match(refused.text, /"path":"\/template\/extends"/);
});

test("a report on the server prints in it once, and in its own look again after", async (t) => {
  const { documents, look } = await serving(t);
  await look(NAMED);
  assert.equal(await look({ ...NAMED, template: sent(1, 0, 0) }), printed(1, 0, 0));
  await look(NAMED);
  const [before, , after] = documents;
  assert.match(before ?? "", /<body class="ps-sla/);
  assert.equal(after, before);
});

test("without `extends`, it keeps the layout of the report's own template", async (t) => {
  const { server, documents, look } = await serving(t);
  const design = accent(1, 0, 0);
  assert.equal(await look({ ...NAMED, template: { design } }), printed(1, 0, 0));
  assert.equal(await look({ ...NAMED, template: { extends: "sla", design } }), printed(1, 0, 0));
  await look({ ...NAMED, template: { extends: "report", design } });
  const [own, named, other] = documents;
  assert.match(own ?? "", /<body class="ps-sla/);
  assert.equal(own, named);
  assert.match(other ?? "", /<body class="ps-report/);

  // the design is checked over that template too, and a base nobody offers is named as sent
  const wrong = [
    [
      { design: designOf({ page: { margin: { top: points(9000) } } }) },
      "/template/design/tokens/page/margin/top",
    ],
    [{ extends: "nobody", design }, "/template/extends"],
  ] as const;
  for (const [template, place] of wrong) {
    const answer = await postJson(server, "/v1/validate", { ...NAMED, template });
    const { errors } = (await answer.json()) as { errors: { path: string }[] };
    assert.deepEqual(
      errors.map(({ path }) => path),
      [place],
    );
  }
});

test("a broken template of the report is its problem, not one of the sent design", async (t) => {
  const templates = templateFolder({ torn: { "design.json": "{" } });
  const reports = reportFolder({ "monthly-sla.json": { ...monthly(), template: "torn" } });
  const { server } = await started({
    PAGESTONE_TEMPLATES_DIR: templates.dir,
    PAGESTONE_REPORTS_DIR: reports.dir,
  });
  t.after(async () => {
    await server.close();
    templates.remove();
    reports.remove();
  });
  const sentTo = (route: string, template?: object) =>
    postJson(server, route, { ...NAMED, ...(template && { template }) });
  for (const route of ["/v1/render", "/v1/validate"]) {
    const without = await problemOf(await sentTo(route));
    assert.deepEqual(without, [422, "template-broken"]);
    assert.deepEqual(await problemOf(await sentTo(route, { design: accent(1, 0, 0) })), without);
  }
});

test("callers at the same time each get their own look, and the name keeps its own", async (t) => {
  const { look } = await serving(t);
  const colours = [
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
  ];
  const looks = await Promise.all(
    colours.map((each) => look({ ...PLAIN, template: sent(...each) })),
  );
  assert.deepEqual(
    looks,
    colours.map((each) => printed(...each)),
  );
  assert.equal(await look({ ...PLAIN, template: "company" }), printed(0, 0, 1));
});

/** A colour a chart and a diagram refuse, as the series colour and as the fill of a node. */
const faint = {
  $type: "color",
  $value: { colorSpace: "srgb", components: [1, 0, 0], alpha: 0.5 },
};
const CHART = {
  type: "chart",
  chart: "bar",
  data: "rows",
  category: "month",
  series: [{ column: "sold" }],
};
const DIAGRAM = { type: "diagram", format: "mermaid", content: "flowchart LR\n  A --> B" };
const drawing = (block: object) => ({
  schemaVersion: 1,
  report: { schemaVersion: 1, title: "Drawn", sections: [{ blocks: [block] }] },
  data: [{ name: "rows", format: "json", content: '[{ "month": "May", "sold": 1 }]' }],
});

/** A sent design with one colour no drawing takes, and the template it lies over. */
const faintly = (tokens: object, base?: string) => ({
  design: designOf({ color: tokens }),
  ...(base === undefined ? {} : { extends: base }),
});

/** What is sent, the block that cannot be drawn in it, and the token of the request that is to blame. */
const UNDRAWABLE: readonly [what: string, template: object, block: object, token: string][] = [
  ["a series colour", faintly({ chart: { 1: faint } }), CHART, "color/chart/1"],
  [
    "the accent, which gives a series its colour",
    faintly({ accent: faint }),
    CHART,
    "color/accent",
  ],
  ["the fill of a node", faintly({ surface: { subtle: faint } }), DIAGRAM, "color/surface/subtle"],
  [
    "the strong line, which gives a node its border",
    faintly({ line: { strong: faint } }),
    DIAGRAM,
    "color/line/strong",
  ],
  [
    "a colour the template below gives a series",
    faintly({ brand: faint }, "branded"),
    CHART,
    "color/brand",
  ],
  [
    "a colour the template below gives a node",
    faintly({ brand: faint }, "branded"),
    DIAGRAM,
    "color/brand",
  ],
];

for (const [what, template, block, token] of UNDRAWABLE) {
  test(`${what}, see-through, fails a report that draws with it, at its place`, async (t) => {
    const { server, documents, look } = await serving(t);
    await look({ ...PLAIN, template });
    assert.equal(documents.length, 1);
    const request = { ...drawing(block), template };
    const client = await httpClient(new URL("/mcp", server.url), "modern");
    t.after(() => client.close());
    const answers = [
      await (await postJson(server, "/v1/render", request)).json(),
      await (await postJson(server, "/v1/validate", request)).json(),
      (await call(client, "render_report", { request })).data,
      (await call(client, "validate_report", { request })).data,
    ] as (Record<string, unknown> | undefined)[];
    for (const problem of answers) {
      assert.equal(problem?.code, block === CHART ? "chart-design" : "diagram-design");
      assert.equal(problem.path, `/template/design/tokens/${token}`);
      assert.ok(String(problem.detail).startsWith(token.replaceAll("/", ".")));
      assert.match(String(problem.hint), /opaque colour/);
    }
  });
}

test("a see-through accent still draws a diagram, which shows it as it looks on the page", async (t) => {
  const { server } = await serving(t);
  const request = { ...drawing(DIAGRAM), template: faintly({ accent: faint }) };
  assert.equal((await postJson(server, "/v1/validate", request)).status, 200);
});
