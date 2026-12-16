// The whole-change check of scripts/whole-change.ts, on descriptions like the ones people send: the
// template filled in, left empty, left as its comment only, and the edge cases around them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  HEADING,
  RELEASE_HEADING,
  RELEASE_TEMPLATE,
  TEMPLATE,
  answer,
  section,
  verdict,
} from "../../scripts/whole-change.ts";

const template = readFileSync(TEMPLATE, "utf8");
const code = ["src/engine/index.ts"];

/** The template with text written below the whole-change comment. */
const filled = (text: string) =>
  template.replace(/(## Whole-change check\n\n<!--[\s\S]*?-->\n)/, `$1\n${text}\n`);

const check = (body: string | null, files = code, author = "someone") =>
  verdict({ author, body, files }, template);

test("the template has the section the check reads", () => {
  assert.ok(template.includes(`## ${HEADING}\n`));
  assert.ok(section(template)?.includes("<!--"));
});

test("a filled section passes", () => {
  const body = filled("Code: `src/engine/index.ts` read whole; its one job is the entry point.");
  assert.notEqual(filled("x"), template, "the template changed: adjust filled()");
  assert.equal(check(body).ok, true);
  assert.match(answer(body, template), /read whole/);
});

test("an empty section fails", () => {
  const body = "## Summary\n\nFixes #1\n\n## Whole-change check\n\n## Test plan\n\nnpm test\n";
  assert.equal(check(body).ok, false);
  assert.match(check(body).message, /section holds no answer/);
});

test("a section with the template's comment alone fails", () => {
  assert.equal(check(template).ok, false);
  // also with Windows line endings, which the web editor may send: the section reads as with LF
  const crlf = template.replace(/\n/g, "\r\n");
  assert.equal(section(crlf), section(template));
  assert.equal(check(crlf).ok, false);
  // and with the comment markers taken away, so the template's prompts stand as text
  assert.equal(check(template.replace(/<!--|-->/g, "")).ok, false);
});

test("a description without the section, or without any text, fails", () => {
  assert.match(check("## Summary\n\nFixes #1\n").message, /has no "## Whole-change check" section/);
  assert.equal(check(null).ok, false);
  assert.equal(check("").ok, false);
});

test("an answer under a heading of its own level ends at the next section", () => {
  const body = "## Whole-change check\n\n### Code\n\nRead whole.\n\n## Test plan\n\nnpm test\n";
  assert.equal(section(body), "\n### Code\n\nRead whole.\n");
  assert.equal(check(body).ok, true);
});

test("a heading inside a code block ends nothing; an indented heading counts", () => {
  const fenced = "## Whole-change check\n\n```sh\n# a shell comment\nnpm test\n```\n";
  assert.equal(section(fenced), "\n```sh\n# a shell comment\nnpm test\n```\n");
  assert.equal(section("  ## Whole-change check\nRead whole.\n"), "Read whole.\n");
});

test("a heading inside a comment ends nothing and makes no release", () => {
  const body = "## Whole-change check\n\n<!--\n## notes\n-->\nRead whole.\n";
  assert.equal(check(body).ok, true);
  const fake = "<!--\n## Release checklist\n-->\n## Whole-change check\n";
  assert.equal(check(fake).ok, false);
});

test("a comment the author left open hides nothing after it as an answer", () => {
  assert.equal(check("## Whole-change check\n\n<!-- my notes\n\n## Test plan\n").ok, false);
});

test("Dependabot and changes to the brand images alone pass deliberately", () => {
  assert.match(check(null, code, "dependabot[bot]").message, /Skipped for dependabot\[bot\]/);
  assert.equal(check(null, code, "dependabot[bot]").ok, true);
  assert.equal(check(null, ["assets/icon.svg"]).ok, true);
  assert.equal(check(null, ["assets/icon.svg", "README.md"]).ok, false);
});

test("a release pull request, written from its own template, passes deliberately", () => {
  const release = readFileSync(RELEASE_TEMPLATE, "utf8");
  assert.ok(release.includes(`## ${RELEASE_HEADING}`), "release.md lost its checklist heading");
  assert.match(check(release, ["package.json", "CHANGELOG.md"]).message, /release pull request/);
});

test("whole-change.yml skips Dependabot by its own name, so the run inside CI still happens", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/whole-change.yml", import.meta.url),
    "utf8",
  );
  const name = /^name: (.+)$/m.exec(workflow)?.[1];
  assert.ok(name, "whole-change.yml has no name");
  assert.ok(
    workflow.includes(`if: github.workflow != '${name}' ||`),
    "the if names another workflow",
  );
});
