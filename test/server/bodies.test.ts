// The bodies the REST server takes and refuses: JSON within the limit, multipart with data sets as
// parts, and the status and code of each body it cannot read, also on the MCP endpoint. The print
// engine is a fake.
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { connect } from "node:net";
import { after, before, suite, test } from "node:test";
import { FAKE_PDF, postJson, problemOf, started, type Started } from "./helpers.ts";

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

suite("the problems of a body", () => {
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
    const streamed = await postInChunks(new URL("/v1/render", running.server.url), 2000, 1000);
    assert.deepEqual(streamed, [413, "request-too-large"]);
  });
});

/** A request whose table reads the data set `services`, which has no content of its own. */
const SERVICES = JSON.stringify({
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    title: "Services",
    sections: [{ blocks: [{ type: "table", data: "services" }] }],
  },
  data: [{ name: "services", format: "csv" }],
});

/** Posts `parts`, each a name and its content, as multipart to /v1/render of `server`. */
function postParts(server: Started["server"], parts: [string, string | Blob][]): Promise<Response> {
  const form = new FormData();
  for (const [name, value] of parts) form.append(name, value);
  return fetch(new URL("/v1/render", server.url), { method: "POST", body: form });
}

/** Posts `body` as it is with the Content-Type `contentType`; the problem's status, code and detail. */
async function postRaw(
  server: Started["server"],
  contentType: string,
  body: string,
): Promise<[number, string, string]> {
  const response = await fetch(new URL("/v1/render", server.url), {
    method: "POST",
    headers: { "content-type": contentType },
    body,
  });
  const { detail } = (await response.clone().json()) as { detail: string };
  return [...(await problemOf(response)), detail];
}

suite("multipart", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("takes the request in the part request and each data set in a part of its name", async () => {
    let html = "";
    running.engine.print = (document) => {
      html = document;
      return Promise.resolve(FAKE_PDF);
    };
    const response = await postParts(running.server, [
      ["request", SERVICES],
      ["services", "name,uptime\nmail,99.9\n"],
    ]);
    assert.equal(response.status, 200);
    assert.match(html, /mail/);
  });

  test("refuses a body without the part request, and a part no data set names", async () => {
    const missing = await postParts(running.server, [["services", "name\nmail\n"]]);
    assert.deepEqual(await problemOf(missing), [400, "request-syntax"]);
    const unknown = await postParts(running.server, [
      ["request", SERVICES],
      ["services", "name\nmail\n"],
      ["other", "x"],
    ]);
    assert.deepEqual(await problemOf(unknown), [422, "content"]);
  });

  test("refuses a part sent twice, and a request part that is not UTF-8", async () => {
    const twice = await postParts(running.server, [
      ["request", SERVICES],
      ["services", "name\nmail\n"],
      ["services", "name\nweb\n"],
    ]);
    assert.deepEqual(await problemOf(twice), [400, "request-syntax"]);
    const latin = new Blob([new Uint8Array([0x7b, 0xe9, 0x7d])]);
    const notUtf8 = await postParts(running.server, [["request", latin]]);
    assert.deepEqual(await problemOf(notUtf8), [400, "request-syntax"]);
  });
});

suite("the number of parts", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("refuses more parts than a request and its data sets, before it reads them", async () => {
    // the request and one part for each of the 50 data sets a request may have: read, then refused
    // for parts no data set names
    const most = Array.from({ length: 50 }, (_, i): [string, string] => [`d${String(i)}`, "x"]);
    const read = await postParts(running.server, [["request", SERVICES], ...most]);
    assert.deepEqual(await problemOf(read), [422, "content"]);
    const more = await postParts(running.server, [["request", SERVICES], ...most, ["d50", "x"]]);
    const body = (await more.clone().json()) as { detail: string };
    assert.deepEqual(await problemOf(more), [400, "request-syntax"]);
    assert.equal(body.detail, "The multipart body has more than 51 parts.");
  });

  test("reads the parts by the boundary it counted, whatever else the header holds", async () => {
    const parts = Array.from(
      { length: 60 },
      (_, i) => `--B\r\ncontent-disposition: form-data; name="d${String(i)}"\r\n\r\nx\r\n`,
    );
    const body = `${parts.join("")}--B--\r\n`;
    const unread = [400, "request-syntax", "The multipart body cannot be read."];
    // a quoted value that holds "; boundary=A" is no parameter: the boundary is B, and counted
    assert.deepEqual(
      await postRaw(running.server, 'multipart/form-data; foo="; boundary=A"; boundary=B', body),
      [400, "request-syntax", "The multipart body has more than 51 parts."],
    );
    // the boundary is "B,x", which no line of this body has: no part is read at all
    for (const contentType of [
      "multipart/form-data; boundary=B,x",
      "multipart/form-data; boundary=B, x",
    ]) {
      assert.deepEqual(await postRaw(running.server, contentType, body), unread);
    }
  });

  test("refuses a boundary longer than RFC 2046 allows, which takes long to find", async () => {
    const boundary = "a".repeat(71);
    const part = `content-disposition: form-data; name="request"\r\n\r\n${SERVICES}`;
    const body = `--${boundary}\r\n${part}\r\n--${boundary}--\r\n`;
    assert.deepEqual(
      await postRaw(running.server, `multipart/form-data; boundary=${boundary}`, body),
      [400, "request-syntax", "The multipart body cannot be read."],
    );
  });
});

test("a refused body flows on for a moment after its answer, then the connection ends", async () => {
  const running = await started({ PAGESTONE_LIMITS_REQUEST_BYTES: "4096" });
  try {
    const { port } = new URL(running.server.url);
    const socket = connect(Number(port), "127.0.0.1");
    let answer = "";
    socket.on("data", (chunk: Buffer) => (answer += chunk.toString()));
    const ended = new Promise<number>((resolve) =>
      socket.on("close", () => {
        resolve(performance.now());
      }),
    );
    socket.write(
      "POST /v1/render HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n" +
        "Content-Length: 100000000\r\n\r\n" +
        "x".repeat(1000),
    );
    const begun = performance.now();
    // the caller sends no more and never ends its body
    const closedAt = await ended;
    assert.match(answer, /^HTTP\/1.1 413/);
    assert.ok(closedAt - begun >= 1500, `ended after ${String(closedAt - begun)} ms`);
  } finally {
    await running.server.close();
  }
});

test("refuses a part sent as text that is not UTF-8, which would lose its letters", async () => {
  const running = await started();
  const boundary = "pagestone-test";
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="request"\r\n\r\n`),
    Buffer.from(SERVICES),
    Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="services"\r\n\r\n`),
    // "name", then "Café" in Latin-1
    Buffer.from([...Buffer.from("name\nCaf"), 0xe9, 0x0a]),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await fetch(new URL("/v1/render", running.server.url), {
    method: "POST",
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    body,
  });
  await running.server.close();
  assert.deepEqual(await problemOf(response), [400, "request-syntax"]);
});

test("the MCP endpoint refuses a body nested deeper than a request in its envelope, unparsed", async () => {
  const running = await started();
  try {
    const answer = await fetch(new URL("/mcp", running.server.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
      },
      body: "[".repeat(1_000_000),
      signal: AbortSignal.timeout(5000),
    });
    const body = (await answer.json()) as { code: string; errors: { code: string }[] };
    assert.equal(answer.status, 422);
    assert.equal(body.code, "request-invalid");
    assert.deepEqual(
      body.errors.map(({ code }) => code),
      ["maxDepth"],
    );
  } finally {
    await running.server.close();
  }
});
