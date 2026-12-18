// The start page at `/`: the service, its MCP endpoint and its links, under the operator's name,
// without a version or a script; a Host that is more than a name and a port names nothing;
// server.startPage off answers 404, and a browser on /mcp gets what any GET gets there.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { newToken, packageVersion, tokenHash } from "../../src/engine/index.ts";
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
    assert.ok(page.includes(`${new URL("/docs/llms.txt", running.server.url).href}</code>`), page);
    assert.doesNotMatch(page, /<script/i);
    assert.doesNotMatch(page, /Authorization/, "no token header without sign-in");
    assert.ok(!page.includes(packageVersion()));
    assert.match(String(answer.headers.get("content-security-policy")), /^default-src 'none'; /);
  } finally {
    await running.server.close();
    rmSync(dirname(site), { recursive: true, force: true });
  }
});

test("shows where the token goes on a server with sign-in", async () => {
  const config = join(mkdtempSync(join(tmpdir(), "pagestone-start-")), "tokens.json");
  const entry = {
    name: "x",
    sha256: tokenHash(newToken()).toString("base64url"),
    scopes: ["render"],
  };
  writeFileSync(config, JSON.stringify({ auth: { tokens: [entry] } }));
  const running = await started({ PAGESTONE_CONFIG: config });
  try {
    const page = await (await fetch(new URL("/", running.server.url))).text();
    assert.match(page, /&quot;Authorization&quot;: &quot;Bearer &lt;token&gt;&quot;/);
  } finally {
    await running.server.close();
    rmSync(dirname(config), { recursive: true, force: true });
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

test("links under the path of server.publicUrl, as a proxy serves the server there", async () => {
  const site = docsSite();
  const running = await started(
    { PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example/pagestone/" },
    undefined,
    site,
  );
  try {
    const page = await (await fetch(new URL("/", running.server.url))).text();
    assert.match(page, /href="\/pagestone\/v1\/openapi.json"/);
    assert.match(page, /href="\/pagestone\/docs\/"/);
    assert.ok(page.includes("<code>https://reports.example/pagestone/docs/llms.txt</code>"), page);
  } finally {
    await running.server.close();
    rmSync(dirname(site), { recursive: true, force: true });
  }
});

test("never links to another host from a path of server.publicUrl that starts with two slashes", async () => {
  const running = await started({
    PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example//other.example",
  });
  try {
    const page = await (await fetch(new URL("/", running.server.url))).text();
    assert.match(page, /href="\/other.example\/v1\/openapi.json"/);
  } finally {
    await running.server.close();
  }
});

test("names the loopback address for a Host with a user, a path or a quote", async () => {
  const running = await started();
  const { port } = new URL(running.server.url);
  try {
    for (const host of ["a@localhost", 'localhost/x"y', "localhost\\@attacker.example"]) {
      const page = await new Promise<string>((resolve, reject) => {
        const sent = request(new URL("/", running.server.url), { headers: { host } });
        sent.on("response", (answer) => {
          let text = "";
          answer.setEncoding("utf8");
          answer.on("data", (chunk: string) => (text += chunk));
          answer.on("end", () => {
            resolve(text);
          });
        });
        sent.on("error", reject);
        sent.end();
      });
      assert.ok(page.includes(`<code>http://localhost:${port}/mcp</code>`), host);
    }
  } finally {
    await running.server.close();
  }
});

test("answers 404 when the operator turns it off", async () => {
  const running = await started({ PAGESTONE_SERVER_START_PAGE: "off" });
  try {
    assert.equal((await fetch(new URL("/", running.server.url))).status, 404);
    const browser = await fetch(new URL("/mcp", running.server.url), {
      headers: { accept: "text/html" },
      redirect: "manual",
    });
    assert.equal(browser.status, 405);
  } finally {
    await running.server.close();
  }
});
