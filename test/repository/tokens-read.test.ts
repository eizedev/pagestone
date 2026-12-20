// Every token of the default design is read by Pagestone's own code: a stylesheet, a template, a
// block or a chart. A token nothing reads changes nothing in any built-in template, so a developer
// who sets it for their brand sees no effect (#632). The check reads the files of src/ that git
// tracks or would track, outside the token source and its generated files, and counts a token as
// read where its CSS property, its dotted path or its property access appears as a whole name. It
// sees text, not meaning: a mention in a comment counts too. The numbered chart series are read
// by their keys in a loop (src/engine/charts/theme.ts), so they count as read where their group is.
// A token holds no tokens, so a name followed by a dot is still that token.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cssName } from "../../src/engine/tokens/css.ts";
import { defaultTokens } from "../../src/engine/tokens/default.ts";
import { resolveTokens } from "../../src/engine/tokens/dtcg.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The groups whose numbered tokens code reads by their keys, each with where. */
const READ_BY_KEY: Readonly<Record<string, string>> = {
  "color.chart": "src/engine/charts/theme.ts, the series in order",
};

/** The text of every file of src/ that may read a token. */
function sources(): string {
  const files = execFileSync(
    "git",
    // -z: names as they are, without git's quoting of unusual characters
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "src"],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => /\.(ts|css|liquid|html)$/.test(file))
    .filter((file) => !file.startsWith("src/engine/tokens/"));
  return files.map((file) => readFileSync(`${root}${file}`, "utf8")).join("\n");
}

/** The ways code names the token at `path`, each matched as a whole name. */
function namesOf(path: readonly string[]): RegExp[] {
  const access = path.map((part) => (/^[A-Za-z_]\w*$/.test(part) ? `.${part}` : `["${part}"]`));
  return [cssName(path), path.join("."), access.join("")].map(
    (name) => new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`),
  );
}

/** Whether code reads the token at `path` by its key in a loop over its group. */
function readByKey(path: readonly string[]): boolean {
  return Object.hasOwn(READ_BY_KEY, path.slice(0, -1).join(".")) && /^\d+$/.test(path.at(-1) ?? "");
}

test("every token of the default design is read by a stylesheet, a template or the code", () => {
  const text = sources();
  const unread = resolveTokens(defaultTokens)
    .filter(({ path }) => !readByKey(path))
    .filter(({ path }) => !namesOf(path).some((name) => name.test(text)))
    .map(({ path }) => path.join("."));
  assert.deepEqual(unread, [], "use these tokens in a built-in template, or leave them out");
});
