// The classes docs/reference/templates.md tells a layout.css to rely on are public interface
// (docs/versioning.md): each is still one a report prints with, and the company example uses no other.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const classesIn = (text: string) =>
  new Set([...text.matchAll(/\.(ps-[a-z-]+)/g)].map(([, name = ""]) => name));

const PAGE = read("docs/reference/templates.md");
const section = PAGE.slice(PAGE.indexOf("### The classes of a"), PAGE.indexOf("### The rules of"));
const listed = classesIn(section);

test("each listed class is one of a built-in layout or a block", () => {
  const given = [
    "src/engine/blocks/blocks.css",
    "src/engine/templates/builtin/titles.css",
    "src/engine/blocks/page.ts",
  ].map(read);
  for (const name of listed)
    assert.ok(
      given.some((text) => text.includes(name)),
      name,
    );
  assert.ok(listed.size > 10);
});

test("the company example relies on no other class", () => {
  const used = classesIn(read("examples/templates/company/layout.css"));
  assert.deepEqual(
    [...used].filter((name) => !listed.has(name)),
    [],
  );
});
