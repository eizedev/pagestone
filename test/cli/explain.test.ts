// pagestone explain: a code's entry as text or JSON, with the exit code and HTTP status an error
// leads to, or the nearest codes for a name that is no code.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { pagestone } from "./run.ts";

const ENTRY = "https://pagestone.dev/reference/problems/#pie-all-zero";

test("prints a code's level, meaning, what to do, an example and the page with more", async () => {
  const result = await pagestone(["explain", "chart-labels-skipped"]);
  assert.equal(result.code, EXIT_CODES.ok);
  const lines = result.stdout.toString().split("\n");
  assert.equal(lines[0], "chart-labels-skipped (warning)");
  assert.ok(lines.some((line) => line.startsWith("What to do: ")));
  assert.ok(lines.some((line) => line.startsWith("Example: ")));
  assert.ok(lines.includes("More: https://pagestone.dev/concepts/charts/#labels-are-text"));
});

test("with --json, the entry is one JSON object with the link to it", async () => {
  const result = await pagestone(["explain", "pie-all-zero", "--json"]);
  const entry = JSON.parse(result.stdout.toString()) as Record<string, string | undefined>;
  assert.deepEqual(Object.keys(entry).sort(), [
    "action",
    "code",
    "docs",
    "level",
    "meaning",
    "see",
  ]);
  assert.equal(entry["code"], "pie-all-zero");
  assert.equal(entry["level"], "warning");
  assert.equal(entry["docs"], ENTRY);
});

test("names the exit code and the HTTP status an error leads to", async () => {
  const text = await pagestone(["explain", "data-value"]);
  assert.equal(
    text.stdout.toString().split("\n")[1],
    "Exit code 1 on the command line, HTTP status 422.",
  );
  const json = await pagestone(["explain", "browser-sandbox", "--json"]);
  const entry = JSON.parse(json.stdout.toString()) as Record<string, unknown>;
  assert.deepEqual([entry["exit"], entry["status"]], [4, 503]);
  // a code only the REST server answers with has no exit code, and one of the command line no status
  const rest = await pagestone(["explain", "request-media-type"]);
  assert.equal(rest.stdout.toString().split("\n")[1], "HTTP status 415.");
  const cli = await pagestone(["explain", "usage-error", "--json"]);
  const own = JSON.parse(cli.stdout.toString()) as Record<string, unknown>;
  assert.deepEqual([own["exit"], own["status"]], [2, undefined]);
});

test("a name that is no code fails with code-unknown and the nearest codes", async () => {
  const result = await pagestone(["explain", "chart-label-skipped"]);
  assert.equal(result.code, EXIT_CODES.usage);
  assert.match(result.stderr, /"chart-label-skipped" is not a code\. \(code-unknown\)/);
  assert.match(result.stderr, /The nearest: chart-labels-skipped/);
  // an inherited name is no code either
  const inherited = await pagestone(["explain", "__proto__"]);
  assert.equal(inherited.code, EXIT_CODES.usage);
  assert.match(inherited.stderr, /\(code-unknown\)/);
  const two = await pagestone(["explain", "a", "b"]);
  assert.equal(two.code, EXIT_CODES.usage);
});
