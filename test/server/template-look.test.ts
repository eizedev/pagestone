// The operator's templates as a caller of the server sees them: the list on REST and MCP, a template
// beside the name of a report, and a changed base, which holds for all that extend it at once.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { newToken, tokenHash } from "../../src/engine/index.ts";
import { accent, accentOf, PLAIN, printed } from "../engine/operator-design.ts";
import { monthly, NAMED, reportFolder } from "../engine/reports/own.ts";
import { templateFolder } from "../engine/templates/own.ts";
import { call, ERAS, httpClient, type Era } from "../mcp/client.ts";
import { waitFor } from "../wait.ts";
import { FAKE_PDF, postJson, problemOf, started } from "./helpers.ts";

const RED = printed(1, 0, 0);
const GREEN = printed(0, 1, 0);
const BLUE = printed(0, 0, 1);
const design = (...components: number[]) => JSON.stringify(accent(...components));

/** A server whose templates `customer` and `project` extend `company`, which is changed by `write`. */
async function serving(t: TestContext) {
  const templates = templateFolder({
    company: { "design.json": design(1, 0, 0) },
    customer: { "template.json": '{"extends":"company"}' },
    project: { "template.json": '{"extends":"customer"}' },
  });
  const reports = reportFolder({ "monthly-sla.json": { ...monthly(), template: "sla" } });
  const running = await started({
    PAGESTONE_TEMPLATES_DIR: templates.dir,
    PAGESTONE_REPORTS_DIR: reports.dir,
    PAGESTONE_FOLDERS_RELOAD_MS: "20",
  });
  t.after(async () => {
    await running.server.close();
    templates.remove();
    reports.remove();
  });
  let html = "";
  running.engine.print = (document) => {
    html = document;
    return Promise.resolve(FAKE_PDF);
  };
  const print = async (request: unknown) => {
    const response = await postJson(running.server, "/v1/render", request);
    return response.status === 200 ? html : (await problemOf(response)).join(" ");
  };
  const write = (content: string) => {
    writeFileSync(join(templates.dir, "company", "design.json"), content);
  };
  return { running, print, write, dir: templates.dir };
}

test("REST and MCP list the templates alike", async (t) => {
  const { running } = await serving(t);
  const answer = await fetch(new URL("/v1/templates", running.server.url));
  assert.equal(answer.status, 200);
  const list = (await answer.json()) as { templates: { name: string; extends?: string }[] };
  assert.deepEqual(list.templates.map(({ name, extends: base }) => [name, base]).slice(-3), [
    ["company", "report"],
    ["customer", "company"],
    ["project", "customer"],
  ]);
  for (const era of Object.keys(ERAS) as Era[]) {
    const client = await httpClient(new URL("/mcp", running.server.url), era);
    assert.deepEqual((await call(client, "list_templates")).data, list);
    await client.close();
  }
});

test("a request that names a report prints with the template it names too", async (t) => {
  const { print } = await serving(t);
  assert.match(await print(NAMED), /<body class="ps-sla/);
  const other = await print({ ...NAMED, template: "customer" });
  assert.match(other, /<body class="ps-report/);
  assert.equal(accentOf(other), RED);
  assert.equal(await print({ ...NAMED, template: "nobody" }), "422 template-unknown");
});

test("a changed base holds for all that extend it; a broken one keeps what was good", async (t) => {
  const { print, write, dir } = await serving(t);
  const all = ["company", "customer", "project"];
  const accents = async () => {
    const printed: unknown[] = [];
    for (const template of all) printed.push(accentOf(await print({ ...PLAIN, template })));
    return printed.join();
  };
  assert.equal(await accents(), all.map(() => RED).join());
  write(design(0, 0, 1));
  await waitFor("the changed base", async () => (await accents()) === all.map(() => BLUE).join());
  write("{");
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(await accents(), all.map(() => BLUE).join());
  rmSync(join(dir, "company", "design.json"));
  write(design(0, 1, 0));
  await waitFor(
    "the corrected base",
    async () => (await accents()) === all.map(() => GREEN).join(),
  );
});

test("only a token that prints or writes reports lists the templates", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "pagestone-template-scopes-"));
  const storage = join(root, "storage");
  mkdirSync(storage);
  const tokens = { render: newToken(), "reports:delete": newToken() };
  const entries = Object.entries(tokens).map(([scope, token]) => ({
    name: scope.replace(":", "-"),
    sha256: tokenHash(token).toString("base64url"),
    scopes: [scope],
  }));
  const config = join(root, "config.json");
  writeFileSync(config, JSON.stringify({ auth: { tokens: entries } }));
  const { server } = await started({ PAGESTONE_CONFIG: config, PAGESTONE_STORAGE_DIR: storage });
  t.after(async () => {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const bearer = (scope: keyof typeof tokens) => ({ authorization: `Bearer ${tokens[scope]}` });
  const list = (headers: Record<string, string>) =>
    fetch(new URL("/v1/templates", server.url), { headers });
  assert.deepEqual(await problemOf(await list({})), [401, "sign-in-required"]);
  const foreign = await list(bearer("reports:delete"));
  assert.deepEqual(await problemOf(foreign), [403, "insufficient-scope"]);
  assert.equal((await list(bearer("render"))).status, 200);

  const endpoint = new URL("/mcp", server.url);
  await assert.rejects(httpClient(endpoint, "modern"));
  const names = async (scope: keyof typeof tokens) => {
    const client = await httpClient(endpoint, "modern", bearer(scope));
    t.after(() => client.close());
    const { tools } = await client.listTools();
    return { client, names: tools.map(({ name }) => name) };
  };
  assert.ok((await names("render")).names.includes("list_templates"));
  const other = await names("reports:delete");
  assert.ok(!other.names.includes("list_templates") && other.names.includes("delete_report"));
  await assert.rejects(call(other.client, "list_templates"), /list_templates/);
});
