// What the server logs: a line when it starts, when it is ready and when it stops, one line per
// request but the health probes, with the id its answer carries, and never anything a caller sent
// (docs/reference/operations.md). The lines themselves are test/server/log.test.ts.
import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, suite, test } from "node:test";
import { readFileSync } from "node:fs";
import { problemOf, postJson, started, invoice, type Started } from "./helpers.ts";

type Line = Record<string, unknown>;

/** The JSON lines a started server wrote, each parsed; a line that is no JSON fails. */
function linesOf(running: Pick<Started, "stderr">): Line[] {
  return running.stderr
    .split("\n")
    .filter((text) => text !== "")
    .map((text) => JSON.parse(text) as Line);
}

/** The lines of `event` since the line count `from`. */
function eventsSince(running: Started, from: number, event?: string): Line[] {
  return linesOf(running)
    .slice(from)
    .filter((line) => event === undefined || line.event === event);
}

/** Waits until the answer's connection closed and its line is written. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** The manifest of an installed library. */
const manifest = (name: string) =>
  JSON.parse(readFileSync(new URL(import.meta.resolve(`${name}/package.json`)), "utf8")) as {
    version: string;
  };
const [ECHARTS, MERMAID] = [manifest("echarts"), manifest("mermaid")];

suite("the lines of requests", () => {
  let running: Started;
  before(async () => {
    running = await started({ PAGESTONE_LOG_FORMAT: "json" });
  });
  after(() => running.server.close());

  test("the start writes started and ready, with the log's settings and no address of a caller", () => {
    const [first, second] = linesOf(running);
    assert.equal(first?.msg, "started");
    assert.equal(first.event, "info");
    assert.equal(first.url, running.server.url);
    assert.deepEqual([first.logLevel, first.logFormat, first.logAddress], ["info", "json", "on"]);
    // the versions of the carried libraries, as their installed manifests give them
    assert.deepEqual([first.echarts, first.mermaid], [ECHARTS.version, MERMAID.version]);
    assert.equal(second?.event, "info");
    assert.match(String(second.msg), /^ready/);
  });

  test("a render writes one request line, with the id its answer carries", async () => {
    const from = linesOf(running).length;
    const response = await postJson(running.server, "/v1/render", invoice());
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    await settle();
    const lines = eventsSince(running, from);
    assert.equal(lines.length, 1);
    const [line] = lines;
    assert.equal(line?.event, "request");
    assert.equal(line.level, "info");
    assert.equal(line.route, "POST /v1/render");
    assert.equal(line.status, 200);
    assert.equal(line.outcome, "ok");
    assert.equal(line.code, undefined);
    assert.equal(typeof line.ms, "number");
    assert.match(String(line.requestId), /^[\w-]{11}$/);
    assert.equal(line.requestId, response.headers.get("x-request-id"));
    assert.match(String(line.traceId), /^[\da-f]{32}$/);
    assert.match(String(line.address), /127\.0\.0\.1$/);
  });

  test("a problem carries the id in its body, and its line the code at warn", async () => {
    const from = linesOf(running).length;
    const response = await postJson(running.server, "/v1/validate", { schemaVersion: 1 });
    const body = (await response.json()) as { requestId: string; code: string };
    await settle();
    const [line] = eventsSince(running, from, "request");
    assert.equal(body.requestId, response.headers.get("x-request-id"));
    assert.deepEqual(
      [line?.requestId, line?.status, line?.outcome, line?.code, line?.level],
      [body.requestId, 422, "error", "request-invalid", "warn"],
    );
  });
});

suite("the ids and the requests without a line", () => {
  let running: Started;
  before(async () => {
    running = await started({ PAGESTONE_LOG_FORMAT: "json" });
  });
  after(() => running.server.close());

  test("takes the trace id of a valid traceparent, and makes a new one for any other", async () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const from = linesOf(running).length;
    for (const traceparent of [`00-${traceId}-00f067aa0ba902b7-01`, `00-${traceId}-zz-01`]) {
      const response = await fetch(new URL("/v1/openapi.json", running.server.url), {
        headers: { traceparent },
      });
      await response.arrayBuffer();
    }
    await settle();
    const [valid, invalid] = eventsSince(running, from, "request");
    assert.equal(valid?.traceId, traceId);
    assert.match(String(invalid?.traceId), /^[\da-f]{32}$/);
    assert.notEqual(invalid?.traceId, traceId);
  });

  test("the health probes write no line, but carry an id", async () => {
    const from = linesOf(running).length;
    for (const path of ["/healthz", "/readyz"]) {
      const response = await fetch(new URL(path, running.server.url));
      assert.match(response.headers.get("x-request-id") ?? "", /^[\w-]{11}$/);
      await response.arrayBuffer();
    }
    await settle();
    assert.deepEqual(eventsSince(running, from), []);
  });

  test("a path or a method nobody serves writes no line at info", async () => {
    const from = linesOf(running).length;
    const missing = await fetch(new URL("/v2/render", running.server.url));
    assert.deepEqual(await problemOf(missing), [404, "not-found"]);
    const method = await fetch(new URL("/v1/render", running.server.url));
    assert.deepEqual(await problemOf(method), [405, "method-not-allowed"]);
    await settle();
    assert.deepEqual(eventsSince(running, from), []);
  });
});

/** Sends a GET with the raw request target `target`, which fetch would normalise. */
function getRaw(url: string, target: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const sent = request(url, { path: target }, (response) => {
      response.resume();
      response.on("end", () => {
        resolve(response.statusCode ?? 0);
      });
    });
    sent.on("error", reject);
    sent.end();
  });
}

suite("at debug", () => {
  let running: Started;
  before(async () => {
    running = await started({ PAGESTONE_LOG_LEVEL: "debug", PAGESTONE_LOG_FORMAT: "json" });
  });
  after(() => running.server.close());

  test("a refused request writes a refused line with its reason, never its path", async () => {
    const from = linesOf(running).length;
    await (await fetch(new URL("/v2/secret-path", running.server.url))).arrayBuffer();
    assert.equal(await getRaw(running.server.url, "//elsewhere/v1/render"), 400);
    await settle();
    const lines = eventsSince(running, from, "refused");
    assert.deepEqual(
      lines.map((line) => [line.level, line.status, line.reason, line.code, line.route]),
      [
        ["debug", 404, "not_found", "not-found", undefined],
        ["warn", 400, "bad_request", "request-syntax", undefined],
      ],
    );
    assert.ok(!running.stderr.includes("secret-path"));
    assert.ok(!running.stderr.includes("elsewhere"));
  });
});

test("nothing a caller sent reaches the log, even at debug: path, query, headers, body, data", async () => {
  const running = await started({ PAGESTONE_LOG_LEVEL: "debug", PAGESTONE_LOG_FORMAT: "json" });
  try {
    const canary = "Canary7q3x";
    const report = invoice();
    report.report.title = `${canary} title`;
    const from = linesOf(running).length;
    const url = new URL(`/v1/render?${canary}=${canary}`, running.server.url);
    const headers = {
      "content-type": "application/json",
      "user-agent": canary,
      "x-request-id": canary,
      "x-forwarded-for": canary,
      authorization: `Bearer ${canary}`,
      cookie: `${canary}=${canary}`,
    };
    const json = await fetch(url, { method: "POST", headers, body: JSON.stringify(report) });
    assert.equal(json.status, 200);
    await json.arrayBuffer();
    // a multipart body with a data set in a file part, which the request does not have
    const form = new FormData();
    form.append("request", JSON.stringify(report));
    form.append(canary, new Blob([`name\n${canary}\n`]), `${canary}.csv`);
    const multipart = await fetch(url, { method: "POST", body: form });
    assert.equal(multipart.status, 422);
    // requests the schema refuses at a place a caller named: a property, a data set, a token group
    for (const refused of [
      { report: { ...report.report, [canary]: canary } },
      { report: report.report, data: [{ name: canary, format: "csv", [canary]: 1 }] },
      { report: report.report, tokens: { schemaVersion: 1, tokens: { [canary]: { $value: 1 } } } },
    ]) {
      const invalid = await postJson(running.server, "/v1/validate", {
        schemaVersion: 1,
        ...refused,
      });
      assert.equal(invalid.status, 422);
    }
    const syntax = await postJson(running.server, "/v1/validate", `{"${canary}":`);
    assert.equal(syntax.status, 400);
    await settle();
    const lines = eventsSince(running, from, "request");
    assert.equal(lines.length, 6);
    // the refused requests' lines name the place, with the caller's names as *
    assert.deepEqual(
      lines.slice(2, 5).map((line) => line.path),
      ["/report/*", "/data/0/*", "/tokens/tokens/*"],
    );
    assert.ok(!running.stderr.includes(canary), running.stderr);
    // the id the caller sent never replaces the server's own
    assert.notEqual(json.headers.get("x-request-id"), canary);
  } finally {
    await running.server.close();
  }
});

suite("an unexpected error", () => {
  for (const level of ["info", "debug"] as const) {
    test(`writes an error line with its kind, and its message only at debug (${level})`, async () => {
      const running = await started({ PAGESTONE_LOG_LEVEL: level, PAGESTONE_LOG_FORMAT: "json" });
      try {
        running.engine.print = () => Promise.reject(new TypeError("broken in print"));
        const response = await postJson(running.server, "/v1/render", invoice());
        const body = (await response.json()) as { code: string; requestId: string };
        assert.equal(body.code, "internal");
        await settle();
        const [error] = linesOf(running).filter((line) => line.event === "error");
        assert.equal(error?.level, "error");
        assert.equal(error.error, "TypeError");
        assert.equal(error.requestId, body.requestId);
        assert.equal(error.route, "POST /v1/render");
        assert.equal(error.detail, level === "debug" ? "broken in print" : undefined);
        assert.equal(running.stderr.includes("broken in print"), level === "debug");
        const [line] = linesOf(running).filter((each) => each.event === "request");
        assert.deepEqual([line?.status, line?.level, line?.code], [500, "error", "internal"]);
      } finally {
        await running.server.close();
      }
    });
  }
});

suite("the log's settings", () => {
  test("warn drops what went well, keeps what did not, and the start and stop", async () => {
    const running = await started({ PAGESTONE_LOG_LEVEL: "warn", PAGESTONE_LOG_FORMAT: "json" });
    await (await postJson(running.server, "/v1/render", invoice())).arrayBuffer();
    await (await postJson(running.server, "/v1/validate", {})).arrayBuffer();
    await settle();
    await running.server.close();
    assert.deepEqual(
      linesOf(running).map((line) => [line.event, line.msg, line.status]),
      [
        ["info", "started", undefined],
        ["request", "POST /v1/validate: 422 request-invalid", 422],
        ["info", "stopped", undefined],
      ],
    );
    const stopped = linesOf(running).at(-1);
    assert.equal(typeof stopped?.ms, "number");
  });

  test("off writes nothing at all", async () => {
    const running = await started({ PAGESTONE_LOG_LEVEL: "off" });
    await (await postJson(running.server, "/v1/validate", {})).arrayBuffer();
    await settle();
    await running.server.close();
    assert.equal(running.stderr, "");
  });

  test("address off leaves the caller's address out", async () => {
    const running = await started({ PAGESTONE_LOG_ADDRESS: "off", PAGESTONE_LOG_FORMAT: "json" });
    await (await postJson(running.server, "/v1/validate", {})).arrayBuffer();
    await settle();
    await running.server.close();
    const [line] = linesOf(running).filter((each) => each.event === "request");
    assert.ok(line !== undefined);
    assert.equal("address" in line, false);
    assert.equal(linesOf(running)[0]?.logAddress, "off");
  });

  test("text writes key=value lines", async () => {
    const running = await started({ PAGESTONE_LOG_FORMAT: "text" });
    await running.server.close();
    assert.match(running.stderr, /^time=\S+ level=info event=info msg=started version=\S+ url=/);
  });
});

test("a caller that goes away while its body is read gets a gone line, and no error line", async () => {
  const running = await started({ PAGESTONE_LOG_FORMAT: "json" });
  try {
    await new Promise<void>((resolve) => {
      const sent = request(new URL("/v1/render", running.server.url), {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": "1000" },
      });
      sent.on("error", () => {
        resolve();
      });
      sent.write('{"schemaVersion":', () => {
        setTimeout(() => {
          sent.destroy();
          resolve();
        }, 50);
      });
    });
    await settle();
    const lines = linesOf(running).filter((line) => line.event !== "info");
    assert.deepEqual(
      lines.map((line) => [line.event, line.level, line.status, line.outcome, line.reason]),
      [["request", "warn", undefined, "error", "gone"]],
    );
  } finally {
    await running.server.close();
  }
});
