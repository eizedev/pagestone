// No file git tracks matches .gitignore. A file that does was committed by mistake, such as a
// folder a test run left behind when it was killed (containment.test.ts writes its marker file into
// a .template-test-* folder in the working folder), or a build output. The patterns live in
// .gitignore only: this check reads them through git, so it covers a new pattern unchanged.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("no tracked file matches .gitignore", () => {
  const out = execFileSync(
    "git",
    // -z: names as they are, without git's quoting of unusual characters
    ["ls-files", "-z", "--cached", "--ignored", "--exclude-standard"],
    { cwd: root, encoding: "utf8" },
  );
  const tracked = out.split("\0").filter((file) => file !== "");
  assert.deepEqual(tracked, [], "remove these files from git, or change .gitignore");
});
