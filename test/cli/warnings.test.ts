// The warnings on the command line: validate lists them on standard error as text or JSON and exits
// with 0, render writes them after the PDF, --fail-on warning makes the same request fail with
// render-warnings, and explain prints a code's entry or the nearest codes.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pagestone, problem, scratch } from "./run.ts";

/** A request whose pie has only slices of 0: it prints, with the warning pie-all-zero. */
const ZERO_PIE = JSON.stringify({
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "chart", chart: "pie", data: "d", category: "k", value: "v" }] }],
  },
  data: [
    {
      name: "d",
      format: "csv",
      content: "k,v\na,0\nb,0\n",
      types: [{ column: "v", type: "number" }],
    },
  ],
});

const ENTRY = "https://pagestone.dev/reference/problems/#pie-all-zero";

suite("warnings", () => {
  test("validate lists each warning with its code, place, hint and link, and exits with 0", async () => {
    const result = await pagestone(["validate"], { stdin: ZERO_PIE });
    assert.equal(result.code, EXIT_CODES.ok, result.stderr);
    assert.match(result.stderr, /^pagestone: warning: .+ \(pie-all-zero\)$/m);
    assert.match(result.stderr, /^ {2}at \/report\/sections\/0\/blocks\/0\/value$/m);
    assert.ok(result.stderr.includes(`  See ${ENTRY}`), result.stderr);
    assert.match(result.stdout.toString(), /is a valid render request/);
  });

  test("with --json, the warnings are one JSON line", async () => {
    const result = await pagestone(["validate", "--json"], { stdin: ZERO_PIE });
    const { warnings } = JSON.parse(result.stderr) as {
      warnings: { code: string; docs: string }[];
    };
    assert.deepEqual(
      warnings.map(({ code, docs }) => [code, docs]),
      [["pie-all-zero", ENTRY]],
    );
  });

  test("--fail-on warning fails with render-warnings and exit code 1, listing them", async () => {
    const result = await pagestone(["validate", "--fail-on", "warning", "--json"], {
      stdin: ZERO_PIE,
    });
    assert.equal(result.code, EXIT_CODES.input);
    const failed = problem(result.stderr) as { code: string; warnings?: { code: string }[] };
    assert.equal(failed.code, "render-warnings");
    assert.deepEqual(
      failed.warnings?.map(({ code }) => code),
      ["pie-all-zero"],
    );
  });

  test("--fail-on critical prints with warnings, and another word is wrong usage", async () => {
    const critical = await pagestone(["validate", "--fail-on", "critical"], { stdin: ZERO_PIE });
    assert.equal(critical.code, EXIT_CODES.ok);
    const wrong = await pagestone(["validate", "--fail-on", "error"], { stdin: ZERO_PIE });
    assert.equal(wrong.code, EXIT_CODES.usage);
    assert.match(wrong.stderr, /--fail-on takes critical or warning\. \(usage-error\)/);
  });

  test("the operator's render.failOn cannot be loosened by --fail-on critical", async () => {
    const env = { PAGESTONE_RENDER_FAIL_ON: "warning" };
    const result = await pagestone(["validate", "--fail-on", "critical"], { stdin: ZERO_PIE, env });
    assert.equal(result.code, EXIT_CODES.input);
    assert.match(result.stderr, /\(render-warnings\)/);
  });
});

test("render writes the PDF, then the warnings; --fail-on warning writes no PDF", async () => {
  const work = scratch();
  try {
    const pdf = join(work.dir, "report.pdf");
    const printed = await pagestone(["render", "-o", pdf], { stdin: ZERO_PIE });
    assert.equal(printed.code, EXIT_CODES.ok, printed.stderr);
    assert.ok(existsSync(pdf));
    assert.match(printed.stderr, /\(pie-all-zero\)/);
    const strict = join(work.dir, "strict.pdf");
    const failed = await pagestone(["render", "--fail-on", "warning", "-o", strict], {
      stdin: ZERO_PIE,
    });
    assert.equal(failed.code, EXIT_CODES.input);
    assert.ok(!existsSync(strict));
  } finally {
    work.remove();
  }
});

suite("explain", () => {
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
});
