import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { send, type SendMeans } from "../../src/server/webhooks/send.ts";
import { receiver, type Receiver } from "./webhook-helpers.ts";
import { waitFor } from "../wait.ts";

let hooks: Receiver;

before(async () => {
  hooks = await receiver();
});

after(() => {
  hooks.close();
});

const means = (addresses?: string[], strict?: boolean) => hooks.means(addresses, strict);

const URL_OF = new URL("https://receiver.test/hooks/pdf");
const HEADERS = { "content-type": "application/json", "webhook-id": "msg_1" };

test("a 2xx answer delivers the body with the headers given", async () => {
  hooks.answer = { status: 204 };
  hooks.received.length = 0;
  const attempt = await send(URL_OF, HEADERS, '{"a":1}', means());
  assert.deepEqual(attempt, { outcome: "delivered", status: 204 });
  const [got] = hooks.received;
  assert.ok(got !== undefined);
  assert.equal(got.body, '{"a":1}');
  assert.equal(got.path, "/hooks/pdf");
  assert.equal(got.headers["webhook-id"], "msg_1");
  assert.equal(got.headers["content-length"], "7");
});

test("429 and 5xx are tried again, a redirect and another 4xx are final", async () => {
  const cases: [number, string, string][] = [
    [429, "retry", "the receiver answered 429"],
    [503, "retry", "the receiver answered 503"],
    [302, "failed", "the receiver answered 302; a webhook follows no redirect"],
    [404, "failed", "the receiver answered 404"],
  ];
  for (const [status, outcome, reason] of cases) {
    hooks.answer = { status };
    hooks.received.length = 0;
    assert.deepEqual(await send(URL_OF, HEADERS, "{}", means()), { outcome, status, reason });
    // the redirect is not followed: one request, to the receiver
    assert.equal(hooks.received.length, 1);
  }
});

test("the status is all that counts: an answer whose body never ends delivers at once", async () => {
  hooks.answer = { status: 200, endless: true };
  // within the 300 ms the means give an attempt
  const attempt = await send(URL_OF, HEADERS, "{}", means());
  assert.deepEqual(attempt, { outcome: "delivered", status: 200 });
});

test("a receiver that does not answer in time is tried again", async () => {
  hooks.answer = { status: 200, never: true };
  const attempt = await send(URL_OF, HEADERS, "{}", means());
  assert.deepEqual(attempt, {
    outcome: "retry",
    reason: "the receiver did not answer in time",
    code: "ETIMEDOUT",
  });
});

test("a name with an address a webhook never reaches is refused before it connects", async () => {
  for (const addresses of [["10.0.0.7"], ["8.8.8.8", "169.254.169.254"], ["::ffff:127.0.0.1"]]) {
    const before = hooks.connections();
    const attempt = await send(URL_OF, HEADERS, "{}", means(addresses, true));
    assert.equal(attempt.outcome, "failed", addresses.join());
    assert.equal(
      attempt.reason,
      "the host cannot be reached: its name is not known, or a webhook never reaches its address",
    );
    // the reason names no address the host resolved to
    assert.ok(!addresses.some((address) => attempt.reason?.includes(address)));
    assert.equal(hooks.connections(), before, addresses.join());
  }
});

test("an IP address in the address is checked before the request", async () => {
  const before = hooks.connections();
  for (const url of ["https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest"]) {
    const attempt = await send(new URL(url), HEADERS, "{}", means(["127.0.0.1"], true));
    assert.equal(attempt.outcome, "failed", url);
  }
  assert.equal(hooks.connections(), before);
});

test("the socket's address is checked once more after it connects", async () => {
  // a lookup that lets the name through, and a rule that refuses what the socket reached
  const lax = means();
  const attempt = await send(URL_OF, HEADERS, "{}", {
    ...lax,
    allowed: (address) => address !== "127.0.0.1",
    lookup: means(["8.8.8.8"]).lookup as NonNullable<SendMeans["lookup"]>,
    request: (url, options, callback) =>
      // the stand-in connects to the receiver on loopback, whatever the lookup said
      request(
        { ...options, lookup: undefined, host: "127.0.0.1", port: hooks.port, path: url.pathname },
        callback,
      ),
  });
  assert.equal(attempt.outcome, "failed");
  assert.match(attempt.reason ?? "", /never reaches/);
});

test("a stop ends an attempt that runs", async () => {
  hooks.answer = { status: 200, never: true };
  const stop = new AbortController();
  const sent = send(URL_OF, HEADERS, "{}", { ...means(), totalMs: 10_000 }, stop.signal);
  setTimeout(() => {
    stop.abort();
  }, 20);
  assert.deepEqual(await sent, { outcome: "failed", reason: "the server stopped" });
});

test("a name that does not exist fails at once, in the words of a refused address", async () => {
  const unknown = {
    ...means(),
    lookup: ((_name: string, _options: unknown, callback: (error: Error) => void) => {
      callback(Object.assign(new Error("not found"), { code: "ENOTFOUND" }));
    }) as unknown as NonNullable<SendMeans["lookup"]>,
  };
  const refused = await send(URL_OF, HEADERS, "{}", means(["10.0.0.7"], true));
  const missing = await send(URL_OF, HEADERS, "{}", unknown);
  // the status tells a caller nothing of whether an internal name exists
  assert.deepEqual([missing.outcome, missing.reason], [refused.outcome, refused.reason]);
  assert.equal(missing.code, "ENOTFOUND");
});

test("an attempt leaves no listener on the server's signal", async () => {
  hooks.answer = { status: 204 };
  const stop = new AbortController();
  for (let index = 0; index < 12; index += 1)
    await send(URL_OF, HEADERS, "{}", means(), stop.signal);
  assert.equal(getEventListeners(stop.signal, "abort").length, 0);
});

test("a header Node refuses fails the attempt instead of throwing", async () => {
  const attempt = await send(URL_OF, { "user-agent": "bad\nvalue" }, "{}", means());
  assert.equal(attempt.outcome, "retry");
});

test("at most two lookups run at once; the others wait their turn within their time limit", async () => {
  // a resolver that answers only when the test says so
  const waiting: ((error: Error | null, addresses?: unknown) => void)[] = [];
  const slow = {
    ...means(),
    totalMs: 2000,
    lookup: ((_name: string, _options: unknown, callback: (error: Error | null) => void) => {
      waiting.push(callback);
    }) as unknown as NonNullable<SendMeans["lookup"]>,
  };
  hooks.answer = { status: 200 };
  const attempts = [1, 2, 3].map(() => send(URL_OF, HEADERS, "{}", slow));
  // two lookups run, the third waits for one of them instead of failing
  await waitFor("two lookups", () => waiting.length === 2);
  assert.equal(waiting.length, 2);
  waiting[0]?.(null, [{ address: "127.0.0.1", family: 4 }]);
  await waitFor("the third lookup", () => waiting.length === 3);
  waiting[1]?.(null, [{ address: "127.0.0.1", family: 4 }]);
  waiting[2]?.(null, [{ address: "127.0.0.1", family: 4 }]);
  const outcomes = (await Promise.all(attempts)).map(({ outcome }) => outcome);
  assert.deepEqual(outcomes, ["delivered", "delivered", "delivered"]);
});

test("a lookup a timed-out attempt left behind still counts until the resolver answers", async () => {
  const waiting: ((error: Error) => void)[] = [];
  const hung = {
    ...means(),
    lookup: ((_name: string, _options: unknown, callback: (error: Error) => void) => {
      waiting.push(callback);
    }) as unknown as NonNullable<SendMeans["lookup"]>,
  };
  for (let index = 0; index < 3; index += 1) {
    const attempt = await send(URL_OF, HEADERS, "{}", hung);
    assert.equal(attempt.reason, "the receiver did not answer in time");
  }
  // the third attempt never got a lookup: the first two still hold theirs
  assert.equal(waiting.length, 2);
  for (const answer of waiting) answer(Object.assign(new Error("late"), { code: "EAI_AGAIN" }));
  // the parked lookup of the attempt that ended is skipped, not started
  assert.equal(waiting.length, 2);
  hooks.answer = { status: 200 };
  assert.equal((await send(URL_OF, HEADERS, "{}", means())).outcome, "delivered");
});

test("a lookup that throws frees its place", async () => {
  const throwing = {
    ...means(),
    lookup: (() => {
      throw Object.assign(new TypeError("bad arguments"), { code: "ERR_INVALID_ARG_TYPE" });
    }) as unknown as NonNullable<SendMeans["lookup"]>,
  };
  for (let index = 0; index < 3; index += 1) {
    assert.equal((await send(URL_OF, HEADERS, "{}", throwing)).outcome, "retry");
  }
  hooks.answer = { status: 200 };
  assert.equal((await send(URL_OF, HEADERS, "{}", means())).outcome, "delivered");
});
