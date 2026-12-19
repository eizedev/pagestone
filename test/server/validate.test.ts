// /v1/validate reads the data sets of a request and renders its blocks as /v1/render does, without
// printing: inline content and multipart parts, a block that fails on its data, and the operator's
// limits of a picture and a drawing.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { BLOCK_LIMITS } from "../../src/engine/index.ts";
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
    assert.deepEqual(await problemOf(without), [422, "content"]);
  });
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
  // their ceilings are their defaults, so an operator can only lower them
  const half = { image: BLOCK_LIMITS.imageBytes / 2, svg: BLOCK_LIMITS.svgBytes / 2 };
  const lowered = {
    PAGESTONE_LIMITS_BLOCK_IMAGE_BYTES: String(half.image),
    PAGESTONE_LIMITS_BLOCK_SVG_BYTES: String(half.svg),
  };
  for (const block of blocks(half)) {
    const passed = await validate({}, block);
    assert.deepEqual([passed.status, await passed.json()], [200, { valid: true }], block.type);
    // with the lowered settings, the renderer refuses it with its own code
    assert.deepEqual(await problemOf(await validate(lowered, block)), [422, "block-too-large"]);
  }
  // over the default, the renderer refuses it too, not the schema with its maxLength
  const over = { image: BLOCK_LIMITS.imageBytes, svg: BLOCK_LIMITS.svgBytes };
  for (const block of blocks(over)) {
    assert.deepEqual(await problemOf(await validate({}, block)), [422, "block-too-large"]);
  }
});
