// The place a log line holds (src/server/log-path.ts): indexes and the schemas' property names
// stay, every name a caller chose becomes `*`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { problemPath } from "../../src/server/log-path.ts";

const logPath = (path: string | undefined) => problemPath({ path });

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
  assert.equal(logPath("Marker/0"), "*/0");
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
