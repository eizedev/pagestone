// Every test of `npm test` and `npm run golden` ends within a time limit, and the run ends with it.
// node --test gives a test no time limit of its own, and a test file's process ends only once
// nothing keeps it alive: a test that waits on a browser that never answers held CI's test job
// until its 10-minute limit, with no failure named. --test-timeout fails such a test by name;
// --test-force-exit then ends its file although the browser still runs. Each alone is not enough.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
  scripts: Record<string, string>;
};

/** The longest a test may take: three times the slowest one on GitHub's runner, about 20 s. */
const MOST_MS = 60_000;

for (const name of ["test", "golden"]) {
  test(`npm run ${name} gives each test a time limit and ends when the tests end`, () => {
    const script = manifest.scripts[name] ?? "";
    assert.match(script, /^node --test /, script);
    const limit = /(?:^| )--test-timeout=(\d+)(?: |$)/.exec(script)?.[1];
    assert.ok(limit !== undefined, `${name} sets no --test-timeout: ${script}`);
    assert.ok(Number(limit) > 0 && Number(limit) <= MOST_MS, `${name}: --test-timeout=${limit}`);
    assert.match(script, /(?:^| )--test-force-exit(?: |$)/, script);
  });
}
