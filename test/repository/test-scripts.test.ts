// Every test of `npm test` and `npm run golden` ends within a time limit, and the run ends with it.
// node --test gives a test no time limit of its own, and a test file's process ends only once
// nothing keeps it alive: a test file that did not end, with a browser still running, held CI's
// test job until its 10-minute limit, with no failure named. --test-timeout fails a test that
// waits too long by name; --test-force-exit then ends its file although the browser still runs.
// Each alone is not enough.
// The limit holds for hooks too: an engine whose close() hangs in an `after` hook fails its file.
// The forced exit would drop a file's last results on their way to the runner, so every test
// process writes its output blocking (test/blocking-stdout.ts, #351).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
  scripts: Record<string, string>;
};

for (const name of ["test", "golden"]) {
  test(`npm run ${name} gives each test a time limit, ends when the tests end and reports them all`, () => {
    const script = manifest.scripts[name] ?? "";
    assert.match(script, /^node --import \.\/test\/blocking-stdout\.ts --test /, script);
    // a time limit in milliseconds; package.json gives about three times the slowest test on
    // GitHub's runner (about 20 s in CI's timings), far under the job's 10 minutes
    assert.match(script, /(?:^| )--test-timeout=[1-9]\d*(?: |$)/, script);
    assert.match(script, /(?:^| )--test-force-exit(?: |$)/, script);
  });
}
