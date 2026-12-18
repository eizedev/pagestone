// The issue of the weekly mutation run (scripts/mutation-issue.ts): which missed mutants count as
// new, and what the body says.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  type Part,
  issueBody,
  loadParts,
  missedKey,
  newMissed,
} from "../../scripts/mutation-issue.ts";
import type { Missed } from "../../scripts/mutation.ts";

const mutant = (status: string, line: number, replacement = "a < b") => ({
  mutatorName: "EqualityOperator",
  replacement,
  status,
  location: { start: { line, column: 3 } },
});

const missed = (file: string, line: number, replacement?: string): Missed => ({
  ...mutant("Survived", line, replacement),
  file,
});

test("a missed mutant is new unless the previous run had it, also when its line moved", () => {
  const previous = [missedKey(missed("src/a.ts", 10))];
  const current = [missed("src/a.ts", 12), missed("src/a.ts", 20, "a > b"), missed("src/b.ts", 10)];
  assert.deepEqual(
    newMissed(current, previous).map(({ file, replacement }) => `${file} ${String(replacement)}`),
    ["src/a.ts a > b", "src/b.ts a < b"],
  );
});

test("two equal mutants in one file count as two", () => {
  const previous = [missedKey(missed("src/a.ts", 1))];
  const current = [missed("src/a.ts", 1), missed("src/a.ts", 5)];
  assert.equal(newMissed(current, previous).length, 1);
});

const parts: Part[] = [
  {
    name: "engine-blocks",
    stopped: false,
    report: {
      files: {
        "src/engine/blocks/a.ts": { mutants: [mutant("Killed", 1), mutant("Survived", 2)] },
        "src/engine/blocks/worker.ts": { mutants: [mutant("NoCoverage", 1)] },
      },
    },
  },
  {
    name: "engine-pdf",
    stopped: true,
    report: { files: { "src/engine/pdf/b.ts": { mutants: [mutant("NoCoverage", 4)] } } },
  },
];

test("the body gives each part's score, names stopped parts and unreached files, and lists the new mutants", () => {
  const previous = [missedKey(missed("src/engine/blocks/a.ts", 9))];
  const { body, missed: all, fresh } = issueBody(parts, previous, "https://example.org/run/1");
  assert.match(body, /^\| engine-blocks \| 33\.3 % \| 1 \| 0 \| 1 \| 1 \|$/m);
  assert.match(body, /^\| engine-pdf \(stopped\) \| 0\.0 % \| 0 \| 0 \| 0 \| 1 \|$/m);
  assert.match(body, /^A stopped part reached its time limit/m);
  assert.match(body, /these files in its own thread.*`src\/engine\/blocks\/worker\.ts`/);
  // the worker file is named once, not listed; the stopped part's file is listed
  assert.equal(all.length, 2);
  assert.deepEqual(
    fresh.map((m) => m.file),
    ["src/engine/pdf/b.ts"],
  );
  assert.match(body, /^## New since the previous run: 1 of 2 missed$/m);
  assert.match(body, /^- `src\/engine\/pdf\/b\.ts:4:3` EqualityOperator, no test reached it: /m);
  assert.doesNotMatch(body, /^- `src\/engine\/blocks\/a\.ts/m);
});

test("without a previous run every missed mutant is listed, and the list is capped", () => {
  const mutants = Array.from({ length: 160 }, (_, index) => mutant("Survived", index + 1));
  const report = { files: { "src/a.ts": { mutants } } };
  const { body } = issueBody([{ name: "all", stopped: false, report }], undefined, "run");
  assert.match(body, /^## Missed mutants: 160 \(no previous run to compare with\)$/m);
  assert.equal(body.split("\n").filter((line) => line.startsWith("- `src/")).length, 150);
  assert.match(body, /^- and 10 more in the run's reports$/m);
});

test("a part's full report is read before its incremental one, and a folder without either is left out", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-mutation-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const write = (part: string, file: string, status: string) => {
    mkdirSync(join(dir, part), { recursive: true });
    const report = { files: { "src/a.ts": { mutants: [mutant(status, 1)] } } };
    writeFileSync(join(dir, part, file), JSON.stringify(report));
  };
  write("b-full", "mutation.json", "Killed");
  write("b-full", "incremental.json", "Survived");
  write("a-stopped", "incremental.json", "Survived");
  mkdirSync(join(dir, "c-failed"));
  const parts = loadParts(dir);
  assert.deepEqual(
    parts.map(({ name, stopped }) => `${name} ${String(stopped)}`),
    ["a-stopped true", "b-full false"],
  );
  assert.equal(parts[1]?.report.files["src/a.ts"]?.mutants[0]?.status, "Killed");
});
