// The mutation run of scripts/mutation.ts: which files it hands to StrykerJS, and the job summary it
// writes from StrykerJS's report.
import assert from "node:assert/strict";
import { test } from "node:test";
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
        ],
      },
    },
  };
  const text = summary(report);
  const rows = text.split("\n").filter((line) => line.startsWith("| `src/"));
  // sorted by file; CompileError counts for neither side of the score
  assert.deepEqual(rows, [
    "| `src/a.ts` | 50.0 % | 1 | 1 | 1 | 1 |",
    "| `src/b.ts` | 100.0 % | 1 | 0 | 0 | 0 |",
  ]);
  assert.match(text, /^- `src\/a\.ts:3:3` EqualityOperator, survived: `` x `y` ``$/m);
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
  assert.match(text, /The tests caught every mutant\./);
});
