// The bounds of a multipart body, checked on its bytes before the form reader builds its parts
// (src/server/multipart.ts): the number of parts, the boundary the reader takes and its length,
// and the size of a part's headers. Each body here would take the reader long, or more parts.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { invoice, problemOf, started, type Started } from "./helpers.ts";

const REQUEST = JSON.stringify(invoice());

/** A boundary as clients make one; the form reader fails on some bodies with a short one. */
const BOUNDARY = "pagestone-test-0123456789";

/** A part named `name` holding `content`, without its delimiter. */
const part = (name: string, content = "x") =>
  `content-disposition: form-data; name="${name}"\r\n\r\n${content}`;

/** A body of `parts`, each after a delimiter line of `boundary`, and the closing delimiter. */
const form = (parts: string[], boundary = BOUNDARY) =>
  `${parts.map((one) => `--${boundary}\r\n${one}\r\n`).join("")}--${boundary}--\r\n`;

/** `count` parts named d0, d1 and on. */
const parts = (count: number) => Array.from({ length: count }, (_, i) => part(`d${String(i)}`));

/** Posts `body` with the Content-Type `contentType`; the problem's status, code and detail. */
async function post(
  running: Started,
  body: string,
  contentType = `multipart/form-data; boundary=${BOUNDARY}`,
): Promise<[number, string, string]> {
  const response = await fetch(new URL("/v1/render", running.server.url), {
    method: "POST",
    headers: { "content-type": contentType },
    body,
  });
  const { detail } = (await response.clone().json()) as { detail: string };
  return [...(await problemOf(response)), detail];
}

const TOO_MANY = [400, "request-syntax", "The multipart body has more than 51 parts."];
const UNREADABLE = [400, "request-syntax", "The multipart body cannot be read."];

suite("the number of parts", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("is at most the request and one for each of the 50 data sets a request may have", async () => {
    // read, then refused for parts no data set names
    const [status, code] = await post(running, form([part("request", REQUEST), ...parts(50)]));
    assert.deepEqual([status, code], [422, "data-content"]);
    assert.deepEqual(await post(running, form([part("request", REQUEST), ...parts(51)])), TOO_MANY);
  });

  test("counts a first delimiter after other bytes, as the form reader takes it", async () => {
    assert.deepEqual(await post(running, `zz${form(parts(52))}`), TOO_MANY);
  });

  test("is counted by the boundary the form reader takes, whatever else the header holds", async () => {
    // a quoted value that holds "; boundary=A" is no parameter: the boundary is the second one
    const quoted = `multipart/form-data; foo="; boundary=A"; boundary=${BOUNDARY}`;
    assert.deepEqual(await post(running, form(parts(60)), quoted), TOO_MANY);
    // the boundary ends in ",x", which no line of this body has: no part is read at all
    for (const comma of [`boundary=${BOUNDARY},x`, `boundary=${BOUNDARY}, x`]) {
      const contentType = `multipart/form-data; ${comma}`;
      assert.deepEqual(await post(running, form(parts(60)), contentType), UNREADABLE);
    }
  });
});

suite("the boundary and the headers", () => {
  let running: Started;
  before(async () => {
    running = await started();
  });
  after(() => running.server.close());

  test("refuses a boundary longer than RFC 2046 allows, which takes long to find", async () => {
    const boundary = "a".repeat(71);
    const body = form([part("request", REQUEST)], boundary);
    assert.deepEqual(
      await post(running, body, `multipart/form-data; boundary=${boundary}`),
      UNREADABLE,
    );
  });

  test("refuses a part whose headers take more than 16 KiB, which take long to read", async () => {
    // headers that end within 16 KiB after the delimiter are read: a file name of 16,000 characters
    const name = "n".repeat(16_000);
    const long = `content-disposition: form-data; name="request"; filename="${name}"\r\n\r\n${REQUEST}`;
    const read = await fetch(new URL("/v1/render", running.server.url), {
      method: "POST",
      headers: { "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
      body: form([long]),
    });
    assert.equal(read.status, 200);
    // a million header lines took the form reader seconds
    const lines = "a: b\r\n".repeat(5000);
    assert.deepEqual(await post(running, form([`${lines}${part("request", REQUEST)}`])), [
      400,
      "request-syntax",
      "A part's headers take more than 16384 bytes.",
    ]);
  });
});
