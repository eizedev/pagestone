// Every token of the default design is read by Pagestone's own code: a stylesheet, a template, a
// block or a chart. A token nothing reads changes nothing in any built-in template, so a developer
// who sets it for their brand sees no effect (#632). The check reads the files of src/ that git
// tracks, outside the token source and its generated files, and counts a token as read where its
// CSS property, its dotted path or its property access appears. It sees text, not meaning: a
// mention in a comment counts too. The chart series are read by their keys in a loop
// (src/engine/charts/theme.ts), so their group counts as read where the group is.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cssName } from "../../src/engine/tokens/css.ts";
import { defaultTokens } from "../../src/engine/tokens/default.ts";
import { resolveTokens } from "../../src/engine/tokens/dtcg.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The groups whose tokens code reads by their keys, each with where. */
const READ_BY_KEY: Readonly<Record<string, string>> = {
  "color.chart": "src/engine/charts/theme.ts, the series in order",
};

/** The text of every file of src/ that may read a token. */
function sources(): string {
  const files = execFileSync("git", ["ls-files", "src"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(ts|css|liquid|html)$/.test(file))
    .filter((file) => !file.startsWith("src/engine/tokens/"));
  return files.map((file) => readFileSync(`${root}${file}`, "utf8")).join("\n");
}

/** The ways code names the token at `path`. */
function namesOf(path: readonly string[]): string[] {
  const access = path.map((part) => (/^[A-Za-z_]\w*$/.test(part) ? `.${part}` : `["${part}"]`));
  return [cssName(path), path.join("."), access.join("")];
}

test("every token of the default design is read by a stylesheet, a template or the code", () => {
  const text = sources();
  const unread = resolveTokens(defaultTokens)
    .filter(({ path }) => !Object.hasOwn(READ_BY_KEY, path.slice(0, -1).join(".")))
    .filter(({ path }) => !namesOf(path).some((name) => text.includes(name)))
    .map(({ path }) => path.join("."));
  assert.deepEqual(unread, [], "use these tokens in a built-in template, or leave them out");
});
