// /v1/validate reads the data sets of a request and renders its blocks as /v1/render does, without
// printing: inline content and multipart parts, and a block that fails on its data.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { postJson, problemOf, started, type Started } from "./helpers.ts";

suite("validate with the data", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("validates the data and the blocks as a render reads them, inline or as parts", async () => {
    const chart = { type: "chart", chart: "pie", data: "services", category: "name" };
    const request = (value: string, content?: string) => ({
      schemaVersion: 1,
      report: { schemaVersion: 1, sections: [{ blocks: [{ ...chart, value }] }] },
      data: [{ name: "services", format: "json", ...(content === undefined ? {} : { content }) }],
    });
    const inline = JSON.stringify([{ name: "mail", up: 99.9 }]);
    // a column the data set does not have passes the schemas, and fails as the render would
    const missing = await postJson(running.server, "/v1/validate", request("nope", inline));
    assert.deepEqual(await problemOf(missing), [422, "block-column-missing"]);
    const post = (parts: [string, string][]) => {
      const form = new FormData();
      for (const [name, value] of parts) form.append(name, value);
      return fetch(new URL("/v1/validate", running.server.url), { method: "POST", body: form });
    };
    const parts = await post([
      ["request", JSON.stringify(request("up"))],
      ["services", inline],
    ]);
    assert.deepEqual([parts.status, await parts.json()], [200, { valid: true }]);
    const without = await post([["request", JSON.stringify(request("up"))]]);
    assert.deepEqual(await problemOf(without), [422, "content"]);
  });
});
