// The mutation run of scripts/mutation.ts: which files it hands to StrykerJS, the job summary it
// writes from StrykerJS's report, and the code StrykerJS must leave alone.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type Report, readMutate, selectFiles, summary } from "../../scripts/mutation.ts";

test("only files the config's mutate patterns take are mutated", async () => {
  const files = [
    "src/engine/decimal/decimal.ts",
    "src/engine/tokens/generated/tokens.ts",
    "src/engine/blocks/blocks.css",
    "test/engine/decimal.test.ts",
    "scripts/growth.ts",
  ];
  assert.deepEqual(selectFiles(files, await readMutate()), ["src/engine/decimal/decimal.ts"]);
});

const mutant = (status: string, line: number, replacement = "a < b") => ({
  mutatorName: "EqualityOperator",
  replacement,
  status,
  location: { start: { line, column: 3 } },
});

test("the summary gives the score per file and lists the mutants the tests missed", () => {
  const report: Report = {
    files: {
      "src/b.ts": { mutants: [mutant("Killed", 1), mutant("CompileError", 2)] },
      "src/a.ts": {
        mutants: [
          mutant("Killed", 1),
          mutant("Timeout", 2),
          mutant("Survived", 3, "x\n  `y`"),
          mutant("NoCoverage", 4),
          mutant("Survived", 5, "``"),
        ],
      },
    },
  };
  const text = summary(report);
  const rows = text.split("\n").filter((line) => line.startsWith("| `src/"));
  // sorted by file; CompileError counts for neither side of the score
  assert.deepEqual(rows, [
    "| `src/a.ts` | 40.0 % | 1 | 1 | 2 | 1 |",
    "| `src/b.ts` | 100.0 % | 1 | 0 | 0 | 0 |",
  ]);
  assert.match(text, /^- `src\/a\.ts:3:3` EqualityOperator, survived: `` x `y` ``$/m);
  assert.match(text, /^- `src\/a\.ts:5:3` EqualityOperator, survived: ``` `` ```$/m);
  assert.match(text, /^- `src\/a\.ts:4:3` EqualityOperator, no test reached it: /m);
  assert.doesNotMatch(text, /src\/b\.ts:/);
});

test("the summary caps the list and says how many more the HTML report holds", () => {
  const mutants = Array.from({ length: 105 }, (_, index) => mutant("Survived", index + 1));
  const text = summary({ files: { "src/a.ts": { mutants } } });
  assert.equal(text.split("\n").filter((line) => line.startsWith("- `src/")).length, 100);
  assert.match(text, /^- and 5 more in the HTML report$/m);
});

test("a report without missed mutants says so", () => {
  const text = summary({ files: { "src/a.ts": { mutants: [mutant("Killed", 1)] } } });
  assert.match(text, /^No mutant survived\.$/m);
});

test("a file no test reached is named once, not listed mutant by mutant", () => {
  const worker = [mutant("NoCoverage", 1), mutant("NoCoverage", 2), mutant("CompileError", 3)];
  const text = summary({ files: { "src/worker.ts": { mutants: worker } } });
  assert.match(text, /^No test reached `src\/worker\.ts` in its own thread\./m);
  assert.doesNotMatch(text, /^- `src\/worker\.ts:/m);
  assert.match(text, /^No other mutant survived\.$/m);
  assert.match(text, /^\| `src\/worker\.ts` \| 0\.0 % \| 0 \| 0 \| 0 \| 2 \|$/m);
});

test("a run the time limit stopped says so, names the files not reached and blames no worker", () => {
  const report = {
    files: {
      "src/a.ts": { mutants: [mutant("Killed", 1)] },
      // StrykerJS finds no-coverage mutants before the first test: a file can show only those
      "src/b.ts": { mutants: [mutant("NoCoverage", 1)] },
    },
  };
  const stopped = { minutes: 40, given: ["src/a.ts", "src/b.ts", "src/c.ts"] };
  const text = summary(report, stopped);
  assert.match(text, /^Stopped at the time limit of 40 minutes\. /m);
  assert.match(text, /^Not in the report \(not reached, or without mutants\): `src\/c\.ts`\.$/m);
  assert.doesNotMatch(text, /No test reached/);
  assert.match(text, /^- `src\/b\.ts:1:3` EqualityOperator, no test reached it: /m);
  assert.match(text, /The JSON \(incremental\.json\) report is in the artifact/);
  assert.doesNotMatch(summary(report), /Stopped|Not in the report/);
});

/**
 * The lines of a file StrykerJS leaves alone: between `// Stryker disable all` and
 * `// Stryker restore all`, and the line after `// Stryker disable next-line all`.
 */
function disabledLines(text: string): Set<number> {
  const disabled = new Set<number>();
  let on = false;
  let next = false;
  text.split("\n").forEach((line, index) => {
    if (on || next) disabled.add(index);
    next = /\/\/ Stryker disable next-line all\b/.test(line);
    if (/\/\/ Stryker disable all\b/.test(line)) on = true;
    if (/\/\/ Stryker restore all\b/.test(line)) on = false;
  });
  return disabled;
}

test("code that runs in the browser page is left alone by StrykerJS", () => {
  // A mutant calls a counter StrykerJS defines in Node.js, which the page lacks: every print would
  // fail, and the run stops before the first mutant (stryker.config.js).
  const root = new URL("../../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith(".ts"),
  );
  let calls = 0;
  for (const file of files) {
    const text = readFileSync(fileURLToPath(new URL(file, root)), "utf8");
    const lines = text.split("\n");
    const disabled = disabledLines(text);
    lines.forEach((line, index) => {
      const call = /\.evaluate\(\s*(\w+)?/.exec(line);
      if (!call) return;
      calls += 1;
      // a function passed by name: its declaration is left alone; else the call itself
      const name = call[1];
      const named =
        name === undefined
          ? -1
          : lines.findIndex((each) => new RegExp(`function ${name}\\b`).test(each));
      const where = named >= 0 ? named : index;
      assert.ok(
        disabled.has(where),
        `${file}:${String(where + 1)}: wrap it in // Stryker disable all`,
      );
    });
  }
  assert.ok(calls > 0, "no page.evaluate found: the check reads nothing");
});
