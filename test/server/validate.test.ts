// /v1/validate reads the data sets of a request and renders its blocks as /v1/render does, without
// printing: inline content and multipart parts, a block that fails on its data, and the operator's
// limits of a picture and a drawing.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { BLOCK_LIMITS } from "../../src/engine/index.ts";
import { CEILINGS } from "../../src/engine/settings/ceilings.ts";
import { PNG } from "../engine/blocks/helpers.ts";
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
    assert.deepEqual(await problemOf(without), [422, "data-content"]);
  });
});

test("a request gives named values, and one that is missing or not used is told", async () => {
  const running = await started();
  const answer = async (values: object) => {
    const report = {
      schemaVersion: 1,
      values: [{ name: "customer", type: "text" }],
      sections: [{ blocks: [{ type: "heading", text: "{{customer}}" }] }],
    };
    const request = { schemaVersion: 1, values, report };
    const response = await postJson(running.server, "/v1/validate", request);
    const body = (await response.json()) as Record<string, { code: string; path: string }[]>;
    const found = body["errors"] ?? body["warnings"] ?? [];
    return [response.status, ...found.map(({ code, path }) => `${code} ${path}`)];
  };
  assert.deepEqual(await answer({ customer: "A" }), [200]);
  assert.deepEqual(await answer({ customer: "A", b: 1 }), [200, "value-unused /values/b"]);
  assert.deepEqual(await answer({}), [422, "value-missing /values/customer"]);
  await running.server.close();
});

test("the operator's limit, not the schema, decides the size of a picture and a drawing", async () => {
  // a PNG with bytes after its end, which the header check reads past, and a drawing with room in
  // it, each of `bytes` and a little more
  const picture = (bytes: number) =>
    Buffer.concat([Buffer.from(PNG, "base64"), Buffer.alloc(bytes + 1024)]).toString("base64");
  const drawing = (bytes: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"><rect width="4" height="2"/>${" ".repeat(bytes)}</svg>`;
  const blocks = (bytes: { image: number; svg: number }) => [
    { type: "image", mediaType: "image/png", content: picture(bytes.image), alt: "Plan" },
    { type: "svg", content: drawing(bytes.svg), alt: "Plan" },
  ];
  const validate = async (env: NodeJS.ProcessEnv, block: object) => {
    const running = await started(env);
    try {
      const report = { schemaVersion: 1, sections: [{ blocks: [block] }] };
      return await postJson(running.server, "/v1/validate", { schemaVersion: 1, report });
    } finally {
      await running.server.close();
    }
  };
  // raised to their ceilings, a picture and a drawing over the default pass
  const raised = {
    PAGESTONE_LIMITS_BLOCK_IMAGE_BYTES: String(CEILINGS["limits.block.imageBytes"].max),
    PAGESTONE_LIMITS_BLOCK_SVG_BYTES: String(CEILINGS["limits.block.svgBytes"].max),
  };
  const over = { image: BLOCK_LIMITS.imageBytes, svg: BLOCK_LIMITS.svgBytes };
  for (const block of blocks(over)) {
    const passed = await validate(raised, block);
    assert.deepEqual([passed.status, await passed.json()], [200, { valid: true }], block.type);
    // without the settings, the renderer refuses it with its own code, not the schema's maxLength
    assert.deepEqual(await problemOf(await validate({}, block)), [422, "block-too-large"]);
  }
});
