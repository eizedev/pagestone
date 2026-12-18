// The mutation run of scripts/mutation.ts: which files it hands to StrykerJS, the job summary it
// writes from StrykerJS's report, and the code StrykerJS must leave alone.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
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
 * Playwright's calls that run a function they are given in the browser page, the ones `src/` uses
 * and their kin. Any call of these names counts, whatever its object.
 */
const IN_PAGE = new Set(["evaluate", "evaluateHandle", "waitForFunction", "addInitScript"]);

/**
 * The parts of a file StrykerJS leaves alone: from a `// Stryker disable all` to the next
 * `// Stryker restore all`, as [start, end) offsets. Only those two comments count, and only where
 * they lead a statement or a class member, where StrykerJS is sure to read them. Any other
 * `// Stryker` comment, and a disable without its restore, is returned in `wrong`.
 */
function leftAlone(source: ts.SourceFile) {
  const text = source.text;
  const leading = new Set<number>();
  const visit = (node: ts.Node) => {
    if (ts.isStatement(node) || ts.isClassElement(node)) {
      for (const range of ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []) {
        leading.add(range.pos);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const ranges: [number, number][] = [];
  const wrong: number[] = [];
  let from: number | undefined;
  for (const match of text.matchAll(/\/\/ Stryker\b[^\n]*/g)) {
    const kind = /^\/\/ Stryker (disable|restore) all\b/.exec(match[0])?.[1];
    if (kind === undefined || !leading.has(match.index)) wrong.push(match.index);
    else if (kind === "disable" && from === undefined) from = match.index;
    else if (kind === "restore" && from !== undefined) {
      ranges.push([from, match.index]);
      from = undefined;
    } else wrong.push(match.index);
  }
  if (from !== undefined) wrong.push(from);
  return { ranges, wrong };
}

test("code that runs in the browser page is left alone by StrykerJS", () => {
  // stryker.config.js says why: the page has no StrykerJS counters
  const root = new URL("../../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith(".ts"),
  );
  let calls = 0;
  for (const file of files) {
    const text = readFileSync(fileURLToPath(new URL(file, root)), "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const { ranges, wrong } = leftAlone(source);
    const line = (offset: number) => source.getLineAndCharacterOfPosition(offset).line + 1;
    for (const offset of wrong) {
      assert.fail(
        `${file}:${String(line(offset))}: use // Stryker disable all before a statement, and its // Stryker restore all after it`,
      );
    }
    const covered = (node: ts.Node) =>
      ranges.some(([start, end]) => start <= node.getStart() && node.getEnd() <= end);
    const functions = new Map<string, ts.Node>();
    const check = (node: ts.Node) => {
      if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node);
      ts.forEachChild(node, check);
    };
    check(source);
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        IN_PAGE.has(node.expression.name.text)
      ) {
        calls += 1;
        const [given] = node.arguments;
        // a function passed by name: its declaration in the same file is what runs in the page
        const runs = given && ts.isIdentifier(given) ? functions.get(given.text) : given;
        assert.ok(
          runs !== undefined && covered(runs),
          `${file}:${String(line(node.getStart()))}: wrap what runs in the page in // Stryker disable all and // Stryker restore all`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.ok(calls > 0, "no call into the page found: the check reads nothing");
});
