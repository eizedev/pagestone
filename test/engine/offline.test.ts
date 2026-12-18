// Pagestone works without a network (#39, decision 0002): validation and a render with the
// default settings make no connection. While this test runs, fetch, every socket's connect and the
// DNS lookups of the main thread throw: tls, http and undici connect through net.Socket too. The
// template worker (templates/worker.ts) has a realm of its own, which these mocks do not reach;
// the container check below covers it with the rest. The test renders a request with every block type, a diagram included, and the
// example of each built-in template with the real print browser. The browser is held to data:
// URLs on its own (docs/concepts/printing.md); the container image's job in CI prints the same
// examples in a container without a network (.github/workflows/ci.yml).
import assert from "node:assert/strict";
import dns from "node:dns";
import net from "node:net";
import { mock, test } from "node:test";
import {
  createChromiumEngine,
  renderPdf,
  validateRequest,
  type RenderRequest,
} from "../../src/engine/index.ts";
import { jsonBlocks } from "./docs-pages.ts";
import { examples } from "./templates/examples.ts";

/** A request with one block of each type: the examples of the blocks pages, with their data set. */
async function everyBlock(): Promise<RenderRequest> {
  const pages = ["docs/reference/blocks.md", "docs/reference/layout-blocks.md"];
  const found = (await Promise.all(pages.map(jsonBlocks))).flat();
  const rows = found.find(Array.isArray);
  const request = {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Every block",
      sections: [{ blocks: found.filter((block) => !Array.isArray(block)) }],
    },
    data: [
      {
        name: "services",
        format: "json",
        content: JSON.stringify(rows),
        types: [{ column: "checked", type: "date" }],
      },
    ],
  };
  const checked = validateRequest(request);
  assert.ok(checked.valid, JSON.stringify(checked));
  return checked.value;
}

/** Makes each way out of the process throw while `run` runs; returns how often one was tried. */
async function offline(run: () => Promise<void>): Promise<number> {
  const refuse = () => {
    throw new Error("no network in this test");
  };
  const mocks = [
    mock.method(globalThis, "fetch", refuse),
    mock.method(net.Socket.prototype, "connect", refuse),
    mock.method(dns, "lookup", refuse),
    mock.method(dns.promises, "lookup", refuse),
    mock.method(dns, "resolve", refuse),
    mock.method(dns.promises, "resolve", refuse),
  ];
  try {
    await run();
  } finally {
    for (const each of mocks) each.mock.restore();
  }
  return mocks.reduce((sum, each) => sum + each.mock.callCount(), 0);
}

test("every block type and each template's example render without a connection from the main thread", async () => {
  const requests = [await everyBlock(), ...examples().values()];
  const tried = await offline(async () => {
    const engine = createChromiumEngine();
    try {
      for (const request of requests) {
        const checked = validateRequest(request);
        assert.ok(checked.valid, JSON.stringify(checked));
        const pdf = await renderPdf(checked.value, { engine, mermaid: engine });
        assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), "%PDF-");
      }
    } finally {
      await engine.close();
    }
  });
  assert.equal(tried, 0);
});

test("the check counts a connection that is tried", async () => {
  const tried = await offline(() => {
    for (const attempt of [
      () => fetch("https://example.invalid/"),
      () => net.connect(443, "example.invalid"),
      () => {
        dns.lookup("example.invalid", () => undefined);
      },
    ]) {
      assert.throws(attempt, /no network/);
    }
    return Promise.resolve();
  });
  assert.equal(tried, 3);
});
