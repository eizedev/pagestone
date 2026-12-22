// The docs of the container image under /docs/ (#38): the site's files by their names on the docs
// site, a folder by its index.html, a folder without its slash by a redirect, nothing outside the
// site, a content security policy of the server's own origin, and served only while the operator
// wants them. The image's check in CI opens the real site in its browser without a network
// (.github/workflows/image-check.yml).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, suite, test } from "node:test";
import { DOCS_SCRIPT, docsSite, problemOf, started, type Started } from "./helpers.ts";

/** A request to `path` that does not follow a redirect. */
const get = (running: Started, path: string) =>
  fetch(new URL(path, running.server.url), { redirect: "manual" });

/** The fields of the `started` line of `stderr`. */
const startedLine = (stderr: string) =>
  JSON.parse(stderr.split("\n").find((line) => line.includes('"msg":"started"')) ?? "{}") as {
    docs?: string;
  };

/** The paths of the OpenAPI document of `running`. */
const documented = async (running: Started) =>
  Object.keys(((await (await get(running, "/v1/openapi.json")).json()) as { paths: object }).paths);

let site: string;
before(() => {
  site = docsSite();
});
after(() => {
  rmSync(dirname(site), { recursive: true, force: true });
});

suite("served by default", () => {
  let running: Started;
  before(async () => {
    running = await started({}, undefined, site);
  });
  after(() => running.server.close());

  test("answers a page with a policy of the server's own origin and the page's inline script", async () => {
    const response = await get(running, "/docs/");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    const hash = createHash("sha256").update(DOCS_SCRIPT).digest("base64");
    const policy = response.headers.get("content-security-policy") ?? "";
    assert.match(policy, /^default-src 'self';/);
    assert.ok(policy.includes(`script-src 'self' 'sha256-${hash}'`), policy);
    assert.match(await response.text(), /<title>Home<\/title>/);
  });

  test("answers a folder by its index.html, and without its slash by a redirect", async () => {
    const page = await get(running, "/docs/reference/rest-api/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /REST API/);
    for (const [path, location] of [
      ["/docs", "/docs/"],
      ["/docs/reference/rest-api", "/docs/reference/rest-api/"],
    ] as const) {
      const response = await get(running, path);
      assert.equal(response.status, 308, path);
      assert.equal(response.headers.get("location"), location);
      assert.equal(await response.text(), "");
    }
  });

  test("answers each file with its media type", async () => {
    const css = await get(running, "/docs/assets/site.css");
    assert.equal(css.headers.get("content-type"), "text/css; charset=utf-8");
    assert.equal(await css.text(), "body { color: black }");
    const json = await get(running, "/docs/search.json");
    assert.equal(json.headers.get("content-type"), "application/json; charset=utf-8");
    const markdown = await get(running, "/docs/reference/rest-api/index.md");
    assert.equal(markdown.headers.get("content-type"), "text/markdown; charset=utf-8");
    assert.equal(await markdown.text(), "# REST API");
    // an example's data and its finished PDF, which the pages offer as downloads
    const csv = await get(running, "/docs/assets/examples/showcase.csv");
    assert.equal(csv.headers.get("content-type"), "text/csv; charset=utf-8");
    const pdf = await get(running, "/docs/assets/examples/showcase.pdf");
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
  });
});

suite("served by default, and nothing else", () => {
  let running: Started;
  before(async () => {
    running = await started({}, undefined, site);
  });
  after(() => running.server.close());

  test("serves nothing outside the site's files", async () => {
    for (const path of [
      "/docs/nothing.html",
      "/docs/secret.txt",
      "/docs/%2e%2e/secret.txt",
      "/docs/..%2fsecret.txt",
      "/docs//etc/passwd",
      "/docs/%E0%A4%A",
      "/docs/reference/",
    ]) {
      const response = await get(running, path);
      assert.deepEqual(await problemOf(response), [404, "not-found"], path);
    }
  });

  test("says so when it starts, logs the route's name, and lists the routes", async () => {
    assert.equal(startedLine(running.stderr).docs, "served");
    await get(running, "/docs/assets/site.css");
    assert.match(running.stderr, /"route":"GET \/docs\/\{page\}"/);
    assert.doesNotMatch(running.stderr, /site\.css/);
    const paths = await documented(running);
    assert.ok(paths.includes("/docs") && paths.includes("/docs/{page}"), paths.join(" "));
  });
});

/** Starts a server with `env` and the fake site, and answers what /docs/ answers. */
async function docsWith(env: NodeJS.ProcessEnv, dir = site) {
  const running = await started(env, undefined, dir);
  try {
    const response = await get(running, "/docs/");
    await response.arrayBuffer();
    const paths = await documented(running);
    return { status: response.status, line: startedLine(running.stderr).docs, paths };
  } finally {
    await running.server.close();
  }
}

test("serves no docs once the operator sets a name, unless docs.serve is on", async () => {
  const named = await docsWith({ PAGESTONE_BRANDING_NAME: "Acme Reports" });
  assert.deepEqual([named.status, named.line], [404, "off"]);
  assert.ok(!named.paths.some((path) => path.startsWith("/docs")));
  const on = await docsWith({
    PAGESTONE_BRANDING_NAME: "Acme Reports",
    PAGESTONE_DOCS_SERVE: "on",
  });
  assert.deepEqual([on.status, on.line], [200, "served"]);
});

test("serves no docs under a name the configuration file gives either", async () => {
  const folder = mkdtempSync(join(tmpdir(), "pagestone-docs-config-"));
  try {
    const config = join(folder, "config.json");
    writeFileSync(config, JSON.stringify({ branding: { name: "Acme Reports" } }));
    const named = await docsWith({ PAGESTONE_CONFIG: config });
    assert.deepEqual([named.status, named.line], [404, "off"]);
    // the default name set on purpose is still Pagestone's: the docs stay
    const own = await docsWith({ PAGESTONE_BRANDING_NAME: "Pagestone" });
    assert.deepEqual([own.status, own.line], [200, "served"]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("serves no docs where docs.serve is off, or where the installation has none", async () => {
  const off = await docsWith({ PAGESTONE_DOCS_SERVE: "off" });
  assert.deepEqual([off.status, off.line], [404, "off"]);
  const none = await docsWith({ PAGESTONE_DOCS_SERVE: "on" }, dirname(site));
  assert.deepEqual([none.status, none.line], [404, "none"]);
});

test("takes a file where the site's folder should be as no site", async () => {
  const file = join(dirname(site), "secret.txt");
  const none = await docsWith({ PAGESTONE_DOCS_SERVE: "on" }, file);
  assert.deepEqual([none.status, none.line], [404, "none"]);
});

test("answers a file gone since the start as no page", async () => {
  const root = mkdtempSync(join(tmpdir(), "pagestone-docs-test-"));
  writeFileSync(join(root, "index.html"), "<!doctype html><title>Home</title>");
  writeFileSync(join(root, "gone.css"), "body {}");
  const running = await started({}, undefined, root);
  try {
    rmSync(join(root, "gone.css"));
    assert.deepEqual(await problemOf(await get(running, "/docs/gone.css")), [404, "not-found"]);
  } finally {
    await running.server.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("keeps the docs open on a server with sign-in", async () => {
  // an empty list of tokens: sign-in that no token passes, so only the open routes answer
  const config = join(dirname(site), "config.json");
  writeFileSync(config, JSON.stringify({ auth: { tokens: [] } }));
  const running = await started({ PAGESTONE_CONFIG: config }, undefined, site);
  try {
    const page = await get(running, "/docs/");
    assert.equal(page.status, 200);
    await page.arrayBuffer();
    const validate = await fetch(new URL("/v1/validate", running.server.url), { method: "POST" });
    assert.equal(validate.status, 401);
    await validate.arrayBuffer();
    const document = (await (await get(running, "/v1/openapi.json")).json()) as {
      paths: Record<string, { get?: { security?: unknown } }>;
    };
    const operation = document.paths["/docs/{page}"]?.get;
    assert.ok(operation !== undefined);
    assert.equal(operation.security, undefined);
  } finally {
    await running.server.close();
  }
});
