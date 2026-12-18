// The JSON Schemas the server serves under /v1/schemas/ (#39): the published files with their
// `$id` under the operator's schema base, found by the same names as on the docs site, cached by
// ETag, and without sign-in. That validation never fetches a schema is test/engine/schema.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, suite, test } from "node:test";
import { Validator, type Schema } from "@cfworker/json-schema";
import { buildSchemas } from "../../src/engine/index.ts";
import { invoice, started, type Started } from "./helpers.ts";

const FILES = ["report-1.json", "request-1.json", "tokens-1.json"];

/** A published schema of the docs site, as docs/schemas/ holds it. */
const published = (file: string) =>
  JSON.parse(readFileSync(new URL(`../../docs/schemas/${file}`, import.meta.url), "utf8")) as {
    $id: string;
  };

suite("with the default schema base", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("lists each schema file with its $id", async () => {
    const response = await fetch(new URL("/v1/schemas/", running.server.url));
    assert.equal(response.status, 200);
    const body = (await response.json()) as { schemas: { file: string; $id: string }[] };
    assert.deepEqual(body.schemas.map(({ file }) => file).sort(), FILES);
    for (const { file, $id } of body.schemas)
      assert.equal($id, `https://pagestone.dev/schemas/${file}`);
  });

  test("serves each file as the docs site publishes it, as application/schema+json", async () => {
    for (const file of FILES) {
      const response = await fetch(new URL(`/v1/schemas/${file}`, running.server.url));
      assert.equal(response.status, 200, file);
      assert.equal(response.headers.get("content-type"), "application/schema+json; charset=utf-8");
      assert.equal(response.headers.get("cache-control"), "no-cache");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.deepEqual(await response.json(), published(file), file);
    }
    // the configuration file's schema is the operator's: published, not served
    assert.equal(
      (await fetch(new URL("/v1/schemas/config-1.json", running.server.url))).status,
      404,
    );
  });
});

suite("caching and validating with the default schema base", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("answers 304 for the ETag the caller holds, and the file again for any other", async () => {
    const url = new URL("/v1/schemas/request-1.json", running.server.url);
    const etag = (await fetch(url)).headers.get("etag") ?? "";
    assert.match(etag, /^"[\w-]{27}"$/);
    for (const header of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
      const cached = await fetch(url, { headers: { "if-none-match": header } });
      assert.equal(cached.status, 304, header);
      assert.equal(cached.headers.get("etag"), etag);
      assert.equal(await cached.text(), "");
    }
    const other = await fetch(url, { headers: { "if-none-match": '"other"' } });
    assert.equal(other.status, 200);
  });

  test("a request validates against the served schemas alone", async () => {
    const files = await Promise.all(
      FILES.map(
        async (file) =>
          (await (
            await fetch(new URL(`/v1/schemas/${file}`, running.server.url))
          ).json()) as Schema,
      ),
    );
    const [report, request, tokens] = files;
    assert.ok(report && request && tokens);
    const validator = new Validator(request, "2020-12", false);
    validator.addSchema(report);
    validator.addSchema(tokens);
    assert.equal(validator.validate(invoice()).valid, true);
    assert.equal(validator.validate({ schemaVersion: 1 }).valid, false);
  });
});

test("an operator's schema base gives each $id, in the list and in each file", async () => {
  const base = "https://reports.example/v1/schemas/";
  const running = await started({ PAGESTONE_BRANDING_SCHEMA_BASE_URL: base });
  try {
    const list = (await (await fetch(new URL("/v1/schemas/", running.server.url))).json()) as {
      schemas: { file: string; $id: string }[];
    };
    const built = buildSchemas(base);
    for (const { file, $id } of list.schemas) {
      assert.equal($id, `${base}${file}`);
      const response = await fetch(new URL(`/v1/schemas/${file}`, running.server.url));
      const served = (await response.json()) as unknown;
      assert.deepEqual(served, built[file as keyof typeof built]);
    }
  } finally {
    await running.server.close();
  }
});
