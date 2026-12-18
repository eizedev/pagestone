// The start page at `/`: the service, its MCP endpoint and its links, under the operator's name,
// without a version or a script; server.startPage off answers 404.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";
import { packageVersion } from "../../src/engine/index.ts";
import { docsSite, started } from "./helpers.ts";

test("names the service, its MCP endpoint and its links, and nothing that runs", async () => {
  const site = docsSite();
  const running = await started({}, undefined, site);
  try {
    const answer = await fetch(new URL("/", running.server.url));
    assert.equal(answer.status, 200);
    const page = await answer.text();
    assert.match(page, /<h1>Pagestone<\/h1>/);
    assert.ok(page.includes(`${new URL("/mcp", running.server.url).href}</code>`), page);
    assert.match(page, /href="\/v1\/openapi.json"/);
    assert.match(page, /href="\/docs\/"/);
    assert.doesNotMatch(page, /<script/i);
    assert.ok(!page.includes(packageVersion()));
    assert.match(String(answer.headers.get("content-security-policy")), /^default-src 'none'; /);
  } finally {
    await running.server.close();
    rmSync(dirname(site), { recursive: true, force: true });
  }
});

test("shows the operator's name in place of Pagestone, and no docs link without docs", async () => {
  const running = await started({ PAGESTONE_BRANDING_NAME: "Acme <Reports>" });
  try {
    const page = await (await fetch(new URL("/", running.server.url))).text();
    assert.match(page, /<h1>Acme &lt;Reports&gt;<\/h1>/);
    assert.doesNotMatch(page, /pagestone/i);
    assert.doesNotMatch(page, /\/docs\//);
  } finally {
    await running.server.close();
  }
});

test("answers 404 when the operator turns it off", async () => {
  const running = await started({ PAGESTONE_SERVER_START_PAGE: "off" });
  try {
    assert.equal((await fetch(new URL("/", running.server.url))).status, 404);
  } finally {
    await running.server.close();
  }
});
