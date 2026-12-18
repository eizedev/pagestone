// The ratchet of scripts/growth.ts: a new or grown offender fails, a shrunk or gone one fails until
// --update lowers the baseline, and the baseline file stays as Prettier formats it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { GUARD_NAMES, judge, nextBaseline, parseArguments } from "../../scripts/growth.ts";
import {
  EMPTY_BASELINE,
  compareCounts,
  compareLists,
  formatBaseline,
  parseBaseline,
  type Baseline,
} from "../../scripts/growth/ratchet.ts";

const check = { update: false, acceptGrowth: false, fixed: false };

test("a new offender and a grown one fail", () => {
  const baseline = { "a.ts f": [60] };
  const result = compareCounts(baseline, { "a.ts f": [61], "b.ts g": [51] }, "lines");
  assert.deepEqual(result, {
    grew: ["a.ts f: 61 lines, baseline 60", "b.ts g: 51 lines, new"],
    stale: [],
  });
  assert.equal(judge("code", result, check).failed, true);
  assert.equal(judge("code", compareCounts(baseline, baseline, "lines"), check).failed, false);
});

test("a shrunk or gone offender fails until --update lowers the baseline", () => {
  const baseline = { "a.ts f": [60], "a.ts g": [70] };
  const result = compareCounts(baseline, { "a.ts f": [55] }, "lines");
  assert.deepEqual(result, {
    grew: [],
    stale: [
      "a.ts f: 55 lines, baseline 60",
      "a.ts g: 70 lines in the baseline, now within the limit",
    ],
  });
  assert.equal(judge("code", result, check).failed, true);
  assert.equal(judge("code", result, { ...check, update: true }).failed, false);
});

test("growth passes only with --update --accept-growth, and never for a fixed guard", () => {
  const grew = { grew: ["src/a.ts: 301 lines, new"], stale: [] };
  assert.equal(judge("code", grew, { ...check, update: true }).failed, true);
  assert.equal(
    judge("code", grew, { update: true, acceptGrowth: true, fixed: false }).failed,
    false,
  );
  assert.equal(
    judge("package", grew, { update: true, acceptGrowth: true, fixed: true }).failed,
    true,
  );
});

test("anonymous functions of one file compare by their sorted numbers, not by position", () => {
  const baseline = { "a.ts Arrow function": [90, 60] };
  assert.deepEqual(compareCounts(baseline, { "a.ts Arrow function": [90, 70, 60] }, "lines"), {
    grew: ["a.ts Arrow function: 70 lines, new"],
    stale: [],
  });
  assert.deepEqual(compareCounts(baseline, { "a.ts Arrow function": [90, 65] }, "lines"), {
    grew: ["a.ts Arrow function: 65 lines, baseline 60"],
    stale: [],
  });
});

test("a list of findings compares by its entries", () => {
  assert.deepEqual(
    compareLists(["a.ts exports x", "b.ts files"], ["a.ts exports x", "c.ts exports y"]),
    {
      grew: ["c.ts exports y"],
      stale: ["b.ts files: gone"],
    },
  );
});

test("--update keeps the entries of the guards it did not run", () => {
  const baseline: Baseline = { ...EMPTY_BASELINE, unused: ["a.ts exports x"] };
  const docs = { pages: { "docs/index.md": [301] } };
  assert.deepEqual(nextBaseline(baseline, { docs }), { ...baseline, docs });
});

test("the command line takes the guards by name and only the two options", () => {
  // the image guard needs Docker and a built image, so it runs only when named
  assert.deepEqual(
    parseArguments([]).names,
    GUARD_NAMES.filter((name) => name !== "image"),
  );
  assert.deepEqual(parseArguments(["image"]).names, ["image"]);
  assert.deepEqual(parseArguments(["docs", "--update"]), {
    update: true,
    acceptGrowth: false,
    names: ["docs"],
  });
  // --accept-growth alone writes nothing, so it lets nothing pass either
  assert.equal(parseArguments(["--accept-growth"]).acceptGrowth, false);
  assert.throws(() => parseArguments(["--force"]), /unknown option --force/);
  assert.throws(() => parseArguments(["size"]), /no guard size/);
});

test("the committed baseline is formatted as --update writes it", async () => {
  const file = fileURLToPath(new URL("../../scripts/growth-baseline.json", import.meta.url));
  const text = readFileSync(file, "utf8");
  assert.equal(await formatBaseline(JSON.parse(text) as Baseline, file), text);
  const unsorted = {
    ...EMPTY_BASELINE,
    code: { ...EMPTY_BASELINE.code, fileLines: { "b.ts": [301], "a.ts": [302] } },
  };
  const written = await formatBaseline(unsorted, file);
  assert.ok(written.indexOf('"a.ts"') < written.indexOf('"b.ts"'));
});

test("a baseline with a missing or broken key fails with the file and the key", () => {
  const file = "scripts/growth-baseline.json";
  const valid = JSON.stringify(EMPTY_BASELINE);
  assert.deepEqual(parseBaseline(valid, file), EMPTY_BASELINE);
  const code = { functionLines: {}, complexity: {} };
  const broken: [unknown, RegExp][] = [
    [{ ...EMPTY_BASELINE, code }, /code\.fileLines/],
    [{ code: EMPTY_BASELINE.code, docs: EMPTY_BASELINE.docs }, /unused/],
    [{ ...EMPTY_BASELINE, docs: null }, /docs/],
    [{ ...EMPTY_BASELINE, unused: "x" }, /unused/],
    [
      { ...EMPTY_BASELINE, code: { ...EMPTY_BASELINE.code, complexity: { "a.ts f": 21 } } },
      /complexity/,
    ],
    [{ ...EMPTY_BASELINE, extra: {} }, /extra/],
  ];
  for (const [baseline, key] of broken) {
    const text = JSON.stringify(baseline);
    assert.throws(() => parseBaseline(text, file), key, text);
    assert.throws(() => parseBaseline(text, file), /scripts\/growth-baseline\.json/, text);
  }
  assert.throws(() => parseBaseline("{", file), /scripts\/growth-baseline\.json/);
});

test("the script runs when started, and a usage error exits 2 with its message", () => {
  const script = fileURLToPath(new URL("../../scripts/growth.ts", import.meta.url));
  const result = spawnSync(process.execPath, [script, "nonsense"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^growth: no guard nonsense;/);
});
