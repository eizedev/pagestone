// No text of the engine or an interface names Pagestone or links its site, apart from the branding
// defaults (src/engine/branding.ts): an operator can then replace the name and the links in every
// output (decision 0002). The check reads the string and template literals of every TypeScript file
// under src/, so a message, a hint or a schema description cannot bring the name back; comments do
// not count. Other files under src/, such as the templates and their CSS, are read whole.
//
// What stays allowed, because decision 0002 keeps it fixed: the command `pagestone` where a message
// names it to be typed (`pagestone install-browser`), and the `PAGESTONE_` environment variables.
// The engine names the command once, `pagestone`, as COMMAND among the branding defaults: the
// command a hint tells the reader to type, the command line's display name without a setting,
// and the name of the print browser's own folder. The server's log names its
// program once, `pagestone-server`, in src/server/log.ts: the `service` of every line, which a
// collector matches on, and the command its help names, as fixed as the command
// (docs/reference/operations.md).
//
// Known limit: a name built at run time (`"Page" + "stone"`) passes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

/** The files that hold the defaults by design. */
const DEFAULTS = new Set(["engine/branding.ts"]);

/** What a literal may hold: the variables, their prefix and the command to type. */
const ALLOWED = [/PAGESTONE_[A-Z_]*/g, /`pagestone install-browser`/g];

/** The fixed names, each in the one file that defines it: the log's service. */
const FIXED = [{ file: "server/log.ts", literal: "pagestone-server" }];

/** The name or its site, in any case. */
const NAME = /pagestone/i;

/** The string and template literals of TypeScript source. */
function literals(source: string, file: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false));
  return found;
}

const named = (text: string) =>
  NAME.test(ALLOWED.reduce((left, allowed) => left.replace(allowed, ""), text));

test("no literal under src/ names Pagestone or its site, except the branding defaults", () => {
  const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(SRC.length).replaceAll("\\", "/"))
    .filter((file) => !DEFAULTS.has(file));
  assert.ok(files.length > 50, `only ${String(files.length)} files`);
  const found = files.flatMap((file) => {
    const text = readFileSync(join(SRC, file), "utf8");
    const texts = file.endsWith(".ts") ? literals(text, file) : [text];
    return texts
      .filter((literal) => !FIXED.some((fixed) => file === fixed.file && literal === fixed.literal))
      .filter(named)
      .map((literal) => `${file}: ${literal}`);
  });
  assert.deepEqual(found, []);
});

test("the check finds the name in a message and lets the command and the variables pass", () => {
  const source = [
    'const a = "Pagestone ignores it.";',
    "const b = `see https://pagestone.dev/${page}`;",
    'const c = "install it with `pagestone install-browser`";',
    'const d = "PAGESTONE_CLI_NAME";',
    'const e = "pagestone";',
  ].join("\n");
  assert.deepEqual(literals(source, "x.ts").filter(named), [
    "Pagestone ignores it.",
    "see https://pagestone.dev/",
    "pagestone",
  ]);
});
