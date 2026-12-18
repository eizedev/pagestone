// The headers and log codes the server makes of a report's warnings.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { RenderWarning } from "../../src/engine/index.ts";
import { HEADER_ENTRIES, warningCodes, warningHeaders } from "../../src/server/warnings.ts";

const warning = (path?: string): RenderWarning => ({
  code: "chart-labels-skipped",
  message: "m",
  hint: "h",
  ...(path === undefined ? {} : { path }),
});

test("Report-Warnings names at most its limit, each path as a String; the count names all", () => {
  const many = Array.from({ length: HEADER_ENTRIES + 5 }, (_, i) =>
    warning(`/report/${String(i)}`),
  );
  const headers = warningHeaders(many);
  assert.equal(headers["report-warnings-count"], String(HEADER_ENTRIES + 5));
  assert.equal(headers["report-warnings"]?.split(", ").length, HEADER_ENTRIES);
  assert.equal(
    warningHeaders([warning('/a"b\\c'), warning(), warning("/é")])["report-warnings"],
    'chart-labels-skipped;path="/a\\"b\\\\c", chart-labels-skipped, chart-labels-skipped',
  );
  assert.deepEqual(warningHeaders([]), {});
});

test("the log names each code once", () => {
  assert.equal(warningCodes([warning(), warning()]), "chart-labels-skipped");
  assert.equal(warningCodes([]), undefined);
  assert.equal(warningCodes(undefined), undefined);
});
