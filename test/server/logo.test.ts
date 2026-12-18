// The operator's logo on the REST server: read once at the start with the limits the renders use,
// then on every cover that sends none of its own; a file it cannot use stops the start.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { startServer } from "../../src/server/index.ts";
import { FAKE_PDF, fakeEngine, postJson, started } from "./helpers.ts";

/** A PNG of 2 by 1 pixels. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNQTX79//9/AAx6BHE7f23gAAAAAElFTkSuQmCC";

const folder = mkdtempSync(join(tmpdir(), "pagestone-logo-"));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});
const logo = join(folder, "logo.png");
writeFileSync(logo, Buffer.from(PNG, "base64"));

test("a cover without a logo of its own shows the operator's", async () => {
  const running = await started({ PAGESTONE_BRANDING_LOGO: logo });
  let html = "";
  running.engine.print = (document) => {
    html = document;
    return Promise.resolve(FAKE_PDF);
  };
  try {
    const request = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        title: "Covered",
        sections: [{ blocks: [{ type: "cover", title: "Covered" }] }],
      },
    };
    const response = await postJson(running.server, "/v1/render", request);
    assert.equal(response.status, 200);
    assert.ok(html.includes(PNG), "the printed document holds the logo");
  } finally {
    await running.server.close();
  }
});

test("does not start with a logo over the image limit, or one that is a folder", async () => {
  for (const env of [
    { PAGESTONE_BRANDING_LOGO: logo, PAGESTONE_LIMITS_BLOCK_IMAGE_BYTES: "10" },
    { PAGESTONE_BRANDING_LOGO: folder },
  ]) {
    let stderr = "";
    const code = await startServer({
      env,
      stderr: { write: (text: string) => (stderr += text) },
      engine: fakeEngine(),
    });
    assert.equal(code, 2, JSON.stringify(env));
    assert.match(stderr, /The branding setting logo/);
  }
});
