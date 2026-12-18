// The place a log line holds (src/server/log-path.ts): the schemas' property names and the
// indexes of their lists stay, every name a caller chose becomes `*`; on its own, and on the line
// of a refused request.
import assert from "node:assert/strict";
import { test } from "node:test";
import { problemFields } from "../../src/server/log-path.ts";
import { invoice, linesOf, postJson, settle, started } from "./helpers.ts";

const problemPath = (problem: { path?: string; errors?: { path: string }[] }) =>
  problemFields({ code: "x", ...problem }).path;
const logPath = (path: string | undefined) => problemPath(path === undefined ? {} : { path });

test("a path of indexes and the schemas' property names stays as it is", () => {
  for (const path of ["/report/sections/0/blocks/2/series/1/column", "/data/0/types/3/column"]) {
    assert.equal(logPath(path), path);
  }
});

test("a token group's name, a data set's name and an unknown property become *", () => {
  assert.equal(logPath("/tokens/tokens/MarkerGroup/$value"), "/tokens/tokens/*/$value");
  assert.equal(logPath("/data/MarkerSet"), "/data/*");
  // escaped as JSON Pointer: a name with / or ~ in it is one segment
  assert.equal(logPath("/report/Marker~1Key~0x"), "/report/*");
  // a pointer that does not start with / holds no name either
  assert.equal(logPath("Marker/0"), "*/*");
});

test("a number stays only as the index of a list the schemas declare", () => {
  // a token group, a data set or a property named with digits is the caller's text
  assert.equal(logPath("/tokens/tokens/4111111111111111/$value"), "/tokens/tokens/*/$value");
  assert.equal(logPath("/data/0/types/12345"), "/data/0/types/12345");
  assert.equal(logPath("/report/12345"), "/report/*");
  // below a name the caller chose, a number is no index either
  assert.equal(logPath("/tokens/tokens/Marker/sections/7"), "/tokens/tokens/*/sections/*");
  // a number no list holds: a leading zero, or more digits than any list's size
  assert.equal(logPath("/tokens/tokens/sections/007"), "/tokens/tokens/sections/*");
  assert.equal(logPath("/tokens/tokens/lines/4111111111111111"), "/tokens/tokens/lines/*");
});

test("a field of another type, as a tool's problem may carry, is left out", () => {
  const fields = problemFields({ code: "x", path: 7, errors: "Marker", step: "Marker" });
  assert.deepEqual(fields, { code: "x", path: undefined, step: undefined });
  assert.equal(problemFields({ code: "job-timeout", step: "print" }).step, "print");
});

test("a schema error's problem has the first error's path", () => {
  const errors = [{ path: "/report/MarkerKey" }, { path: "/report/title" }];
  assert.equal(problemPath({ errors }), "/report/*");
  assert.equal(problemPath({ path: "/data/0", errors }), "/data/0");
});

test("no path, or the whole request, gives none", () => {
  assert.equal(logPath(undefined), undefined);
  assert.equal(logPath(""), undefined);
});

test("a refused request's line names its place, with each name the caller chose as *", async () => {
  const running = await started({ PAGESTONE_LOG_FORMAT: "json" });
  try {
    const canary = "Canary7q3x";
    // a name of digits only, which a path could take for an index
    const digits = "4111111111111111";
    const { report } = invoice();
    const tokens = (name: string) => ({ schemaVersion: 1, tokens: { [name]: { $value: 1 } } });
    const from = linesOf(running).length;
    // refused at a place a caller named: a property, a data set, two token groups
    for (const refused of [
      { report: { ...report, [canary]: canary } },
      { report, data: [{ name: canary, format: "csv", [canary]: 1 }] },
      { report, tokens: tokens(canary) },
      { report, tokens: tokens(digits) },
    ]) {
      const invalid = await postJson(running.server, "/v1/validate", {
        schemaVersion: 1,
        ...refused,
      });
      assert.equal(invalid.status, 422);
    }
    await settle();
    assert.deepEqual(
      linesOf(running)
        .slice(from)
        .filter((line) => line.event === "request")
        .map((line) => line.path),
      ["/report/*", "/data/0/*", "/tokens/tokens/*", "/tokens/tokens/*"],
    );
    assert.ok(!running.stderr.includes(canary), running.stderr);
    assert.ok(!running.stderr.includes(digits), running.stderr);
  } finally {
    await running.server.close();
  }
});
