// The server's log line by line: its fields and their order, its levels, its two formats, what it
// strips from a text, and the trace id it takes from a W3C traceparent. What the server writes for
// its requests is test/server/request-log.test.ts.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { packageVersion } from "../../src/engine/index.ts";
import { createLog, type LogStream } from "../../src/server/log.ts";
import { traceIdOf } from "../../src/server/requests.ts";

const NOW = new Date("2026-12-18T09:30:00.123Z");

/** A log of `level` and `format` that keeps its lines, on a terminal when `isTTY`. */
function kept(
  level: "debug" | "info" | "warn" | "error" | "off",
  format: "auto" | "text" | "json",
  isTTY?: boolean,
) {
  const lines: string[] = [];
  const stream: LogStream = { write: (text: string) => lines.push(text), isTTY };
  return { log: createLog({ level, format }, stream, () => NOW), lines };
}

suite("a JSON line", () => {
  test("has every field of every line first, in their order, then its own; undefined is left out", () => {
    const { log, lines } = kept("info", "json");
    log.write("warn", "request", "POST /v1/render: 422 request-invalid", {
      status: 422,
      code: "request-invalid",
      route: undefined,
    });
    assert.equal(lines.length, 1);
    assert.ok(lines[0]?.endsWith("}\n"));
    const line = JSON.parse(lines[0] ?? "") as Record<string, unknown>;
    assert.deepEqual(Object.keys(line), [
      "time",
      "level",
      "severity",
      "event",
      "msg",
      "service",
      "version",
      "status",
      "code",
    ]);
    assert.deepEqual(line, {
      time: "2026-12-18T09:30:00.123Z",
      level: "warn",
      severity: 4,
      event: "request",
      msg: "POST /v1/render: 422 request-invalid",
      service: "pagestone-server",
      version: packageVersion(),
      status: 422,
      code: "request-invalid",
    });
  });

  test("numbers each level as RFC 5424 does", () => {
    const { log, lines } = kept("debug", "json");
    for (const level of ["debug", "info", "warn", "error"] as const) log.write(level, "x", "x");
    const severities = lines.map((text) => (JSON.parse(text) as { severity: number }).severity);
    assert.deepEqual(severities, [7, 6, 4, 3]);
  });
});

test("the lines of the server itself repeat msg as message; a request's line does not", () => {
  const { log, lines } = kept("info", "json");
  log.write("info", "started", "started", { url: "http://127.0.0.1:8080" }, true);
  log.write("info", "ready", "ready: the browser started");
  log.write("error", "error", "The server does not start: no", { code: "x" }, true);
  log.write("warn", "request", "POST /v1/render: 422 request-invalid");
  const parsed = lines.map((text) => JSON.parse(text) as Record<string, unknown>);
  assert.deepEqual(
    parsed.map((line) => line.message),
    ["started", "ready: the browser started", "The server does not start: no", undefined],
  );
  assert.deepEqual(Object.keys(parsed[0] ?? {}).slice(6, 8), ["version", "message"]);
  const text = kept("info", "text");
  text.log.write("info", "ready", "ready", {}, true);
  assert.ok(!(text.lines[0] ?? "").includes("message="));
});

suite("levels", () => {
  test("a line is written when its level reaches the setting", () => {
    const { log, lines } = kept("warn", "json");
    log.write("debug", "x", "debug");
    log.write("info", "x", "info");
    log.write("warn", "x", "warn");
    log.write("error", "x", "error");
    assert.deepEqual(
      lines.map((text) => (JSON.parse(text) as { msg: string }).msg),
      ["warn", "error"],
    );
    assert.equal(log.enabled("info"), false);
    assert.equal(log.enabled("error"), true);
  });

  test("a line written always passes every level but off", () => {
    const quiet = kept("error", "json");
    quiet.log.write("info", "started", "started", {}, true);
    assert.equal(quiet.lines.length, 1);
    const off = kept("off", "json");
    off.log.write("error", "error", "The server does not start", {}, true);
    assert.deepEqual(off.lines, []);
    assert.equal(off.log.enabled("error"), false);
  });
});

suite("the text format", () => {
  test("writes key=value pairs without severity, service, traceId and, but on started, version", () => {
    const { log, lines } = kept("info", "text");
    log.write("info", "request", "POST /v1/render: 200", {
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      route: "POST /v1/render",
      status: 200,
      empty: "",
      quoted: 'a "b" c\\d',
    });
    log.write("info", "started", "started", { url: "http://127.0.0.1:8080" });
    assert.deepEqual(lines, [
      'time=2026-12-18T09:30:00.123Z level=info event=request msg="POST /v1/render: 200" route="POST /v1/render" status=200 empty="" quoted="a \\"b\\" c\\\\d"\n',
      `time=2026-12-18T09:30:00.123Z level=info event=started msg=started version=${packageVersion()} url=http://127.0.0.1:8080\n`,
    ]);
  });

  test("auto writes text to a terminal and JSON otherwise", () => {
    assert.equal(kept("info", "auto", true).log.format, "text");
    assert.equal(kept("info", "auto", false).log.format, "json");
    assert.equal(kept("info", "auto").log.format, "json");
    assert.equal(kept("info", "json", true).log.format, "json");
    assert.equal(kept("info", "text", false).log.format, "text");
  });
});

test("no text splits a line, acts on a terminal or turns around, in either format", () => {
  // a line feed, a carriage return, an escape, NEL, the line separator, a bidi override, a zero width space
  const hostile = [
    "a\nb\rc",
    "\u001b",
    "d",
    "\u0085",
    "e",
    "\u2028",
    "f",
    "\u202e",
    "g",
    "\u200b",
    "h",
  ].join("");
  for (const format of ["json", "text"] as const) {
    const { log, lines } = kept("info", format);
    log.write("warn", "x", hostile, { detail: hostile });
    assert.equal(lines.length, 1);
    const text = lines[0] ?? "";
    assert.equal(text.indexOf("\n"), text.length - 1, format);
    assert.ok(
      !["\r", "\u001b", "\u0085", "\u2028", "\u202e", "\u200b"].some((c) => text.includes(c)),
      format,
    );
    assert.ok(text.includes("abcdefgh"), format);
  }
});

test("a text is cut to 500 characters", () => {
  const { log, lines } = kept("info", "json");
  log.write("info", "x", "m".repeat(600), { detail: "d".repeat(600) });
  const line = JSON.parse(lines[0] ?? "") as { msg: string; detail: string };
  assert.deepEqual([line.msg.length, line.detail.length], [500, 500]);
});

suite("the trace id of a traceparent", () => {
  const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  test("is taken from a valid header of version 00, or of a later version with more fields", () => {
    assert.equal(traceIdOf(`00-${traceId}-00f067aa0ba902b7-01`), traceId);
    assert.equal(traceIdOf(`01-${traceId}-00f067aa0ba902b7-01-later`), traceId);
  });

  test("is not taken from a header that does not parse strictly", () => {
    for (const header of [
      undefined,
      ["two", "headers"],
      "",
      `00-${traceId.toUpperCase()}-00f067aa0ba902b7-01`,
      `00-${"0".repeat(32)}-00f067aa0ba902b7-01`,
      `00-${traceId}-${"0".repeat(16)}-01`,
      `ff-${traceId}-00f067aa0ba902b7-01`,
      `00-${traceId}-00f067aa0ba902b7-01-more`,
      `00-${traceId}-00f067aa0ba902b7`,
      `00-${traceId}0-00f067aa0ba902b7-01`,
    ]) {
      assert.equal(traceIdOf(header), undefined, String(header));
    }
  });
});
