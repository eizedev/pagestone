// The REST server as a caller meets it: its routes, the status and code of each problem, and how it
// starts and refuses to. The print engine is a fake (helpers.ts); render.test.ts prints for real.
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { after, before, suite, test } from "node:test";
import { PdfEngineError } from "../../src/engine/index.ts";
import { isLoopback, startServer } from "../../src/server/start.ts";
import {
  FAKE_PDF,
  fakeEngine,
  freePort,
  invoice,
  postJson,
  readExample,
  started,
  type Started,
} from "./helpers.ts";

suite("the routes", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("renders a request to the PDF", async () => {
    const response = await postJson(running.server, "/v1/render", readExample("invoice.json"));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/pdf");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), FAKE_PDF);
  });

  test("validates a request without rendering it", async () => {
    let printed = 0;
    running.engine.print = () => {
      printed += 1;
      return Promise.resolve(FAKE_PDF);
    };
    const response = await postJson(running.server, "/v1/validate", invoice());
    assert.deepEqual([response.status, await response.json()], [200, { valid: true }]);
    assert.equal(printed, 0);
  });

  test("answers whether it lives and whether it is ready", async () => {
    for (const [path, status] of [
      ["/healthz", "ok"],
      ["/readyz", "ready"],
    ] as const) {
      const response = await fetch(new URL(path, running.server.url));
      assert.deepEqual([response.status, await response.json()], [200, { status }]);
    }
  });

  test("serves its OpenAPI document under the operator's name", async () => {
    const response = await fetch(new URL("/v1/openapi.json", running.server.url));
    const document = (await response.json()) as { info: { title: string } };
    assert.equal(document.info.title, "Pagestone");
  });

  test("answers a path it does not know with 404, a wrong method with 405 and Allow", async () => {
    const unknown = await fetch(new URL("/v1/nothing", running.server.url));
    assert.equal(unknown.status, 404);
    assert.equal(unknown.headers.get("content-type"), "application/problem+json; charset=utf-8");
    const wrong = await fetch(new URL("/v1/render", running.server.url));
    assert.equal(wrong.status, 405);
    assert.equal(wrong.headers.get("allow"), "POST");
    assert.equal(((await wrong.json()) as { code: string }).code, "method-not-allowed");
  });
});

/** The status and code of the problem `response` answers with. */
async function problemOf(response: Response): Promise<[number, string]> {
  const body = (await response.json()) as { code: string; type: string; status: number };
  assert.equal(body.type, "about:blank");
  assert.equal(body.status, response.status);
  return [response.status, body.code];
}

/** Posts `count` chunks of `size` bytes without a Content-Length; the status and code answered. */
function postInChunks(url: URL, count: number, size: number): Promise<[number, string]> {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    sent.on("response", (response) => {
      let text = "";
      response.on("data", (chunk: Buffer) => (text += chunk.toString()));
      response.on("end", () => {
        resolve([response.statusCode ?? 0, (JSON.parse(text) as { code: string }).code]);
      });
    });
    sent.on("error", reject);
    for (let i = 0; i < count; i += 1) sent.write("x".repeat(size));
    sent.end();
  });
}

suite("the problems", () => {
  let running: Started;
  before(async () => {
    running = await started({ PAGESTONE_LIMITS_REQUEST_BYTES: "4096" });
  });
  after(() => running.server.close());

  test("a body that is not JSON is request-syntax, 400", async () => {
    const response = await postJson(running.server, "/v1/render", "{ not json");
    assert.deepEqual(await problemOf(response), [400, "request-syntax"]);
  });

  test("a request the schemas refuse is request-invalid, 422, with every error", async () => {
    const response = await postJson(running.server, "/v1/validate", { schemaVersion: 1 });
    const body = (await response.clone().json()) as { errors: unknown[] };
    assert.deepEqual(await problemOf(response), [422, "request-invalid"]);
    assert.ok(body.errors.length > 0);
  });

  test("a body of another type is request-media-type, 415", async () => {
    const response = await fetch(new URL("/v1/render", running.server.url), {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    assert.deepEqual(await problemOf(response), [415, "request-media-type"]);
  });

  test("a body over limits.requestBytes is request-too-large, 413, with or without its length", async () => {
    const declared = await postJson(running.server, "/v1/render", "x".repeat(5000));
    assert.deepEqual(await problemOf(declared), [413, "request-too-large"]);
    // a body sent in chunks has no Content-Length: it is counted as it arrives
    const streamed = await postInChunks(new URL("/v1/render", running.server.url), 5, 1000);
    assert.deepEqual(streamed, [413, "request-too-large"]);
  });

  test("a failure of the print engine is 503 with its code", async () => {
    running.engine.print = () =>
      Promise.reject(new PdfEngineError("crash", "The browser crashed."));
    const response = await postJson(running.server, "/v1/render", invoice());
    assert.deepEqual(await problemOf(response), [503, "crash"]);
  });

  test("an error nobody planned for is internal, 500, and tells nothing of it", async () => {
    const secret = "Rows of Globex Logistics plc at /srv/data";
    running.engine.print = () => Promise.reject(new TypeError(secret));
    const response = await postJson(running.server, "/v1/render", invoice());
    const text = await response.clone().text();
    assert.deepEqual(await problemOf(response), [500, "internal"]);
    assert.doesNotMatch(text, /Globex|srv/);
    assert.match(text, /TypeError/);
  });
});

suite("multipart", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  /** A request whose table reads the data set `services`, which has no content of its own. */
  const services = {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Services",
      sections: [{ blocks: [{ type: "table", data: "services" }] }],
    },
    data: [{ name: "services", format: "csv" }],
  };

  /** Posts `parts` as multipart to /v1/render. */
  function post(parts: Record<string, string>): Promise<Response> {
    const form = new FormData();
    for (const [name, value] of Object.entries(parts)) form.append(name, value);
    return fetch(new URL("/v1/render", running.server.url), { method: "POST", body: form });
  }

  test("takes the request in the part request and each data set in a part of its name", async () => {
    let html = "";
    running.engine.print = (document) => {
      html = document;
      return Promise.resolve(FAKE_PDF);
    };
    const response = await post({
      request: JSON.stringify(services),
      services: "name,uptime\nmail,99.9\n",
    });
    assert.equal(response.status, 200);
    assert.match(html, /mail/);
  });

  test("refuses a body without the part request, and a part no data set names", async () => {
    const missing = await post({ services: "name\nmail\n" });
    assert.deepEqual(await problemOf(missing), [400, "request-syntax"]);
    const unknown = await post({
      request: JSON.stringify(services),
      services: "name\nmail\n",
      other: "x",
    });
    assert.equal(unknown.status, 422);
  });
});

/** What starting with `env` writes and returns, when it does not start. */
async function refused(env: NodeJS.ProcessEnv): Promise<[unknown, string]> {
  let stderr = "";
  const result = await startServer({
    env,
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  return [result, stderr];
}

suite("the start", () => {
  test("does not start on a wrong setting, exit code 2", async () => {
    const [code, stderr] = await refused({ PAGESTONE_SERVER_PORT: "http" });
    assert.equal(code, 2);
    assert.match(stderr, /PAGESTONE_SERVER_PORT: "http" is not a whole number from 1 to 65535/);
  });

  test("refuses an address beyond loopback without sign-in, unless the operator allows it", async () => {
    const [code, stderr] = await refused({ PAGESTONE_SERVER_HOST: "0.0.0.0" });
    assert.equal(code, 2);
    assert.match(stderr, /no sign-in/);
    const open = await started({
      PAGESTONE_SERVER_HOST: "0.0.0.0",
      PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true",
    });
    await open.server.close();
  });

  test("knows which addresses are loopback", () => {
    for (const host of ["127.0.0.1", "127.8.0.1", "::1", "localhost", "::ffff:127.0.0.1"]) {
      assert.ok(isLoopback(host), host);
    }
    for (const host of ["0.0.0.0", "::", "10.0.0.1", "reports.internal", "localhost.example"]) {
      assert.ok(!isLoopback(host), host);
    }
  });

  test("does not start on a port in use, exit code 1", async () => {
    const first = await started();
    const port = new URL(first.server.url).port;
    const [code, stderr] = await refused({ PAGESTONE_SERVER_PORT: port });
    await first.server.close();
    assert.equal(code, 1);
    assert.match(stderr, /EADDRINUSE/);
  });
});

suite("the browser", () => {
  test("is not ready until its browser started, and stops when the browser does not", async () => {
    const engine = fakeEngine();
    let fail: (error: Error) => void = () => undefined;
    engine.start = () => new Promise((_resolve, reject) => (fail = reject));
    const server = await startServer({
      env: { PAGESTONE_SERVER_PORT: await freePort() },
      stderr: { write: () => true },
      engine,
    });
    assert.ok(typeof server !== "number");
    const live = await fetch(new URL("/healthz", server.url));
    assert.equal(live.status, 200);
    const notReady = await fetch(new URL("/readyz", server.url));
    assert.deepEqual(await problemOf(notReady), [503, "not-ready"]);
    fail(new PdfEngineError("launch", "Chromium did not start."));
    await assert.rejects(server.ready, /Chromium did not start/);
    assert.ok(engine.closed);
  });
});
