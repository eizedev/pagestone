// The guides to a template (docs/getting-started/own-template.md and word-template.md), as a reader
// follows them: the files they show make a template that is right and prints without a warning.
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { DIRECTORY } from "../../scripts/doc-images.ts";
import { TEMPLATE_IMAGES } from "../../scripts/template-images.ts";
import { inFolder, pagestone } from "./run.ts";

const guide = (name: string) =>
  readFileSync(new URL(`../../docs/getting-started/${name}.md`, import.meta.url), "utf8");

/** The code blocks of `language` in `text`, in order. */
const blocks = (text: string, language: string) =>
  [...text.matchAll(new RegExp(`^\`\`\`${language}\\n([^]*?)^\`\`\`$`, "gm"))].map(
    ([, code = ""]) => code,
  );

/** Runs each command of the guide, in its order; `render` says which template it prints with. */
async function follow(text: string, cwd: string): Promise<void> {
  for (const command of blocks(text, "bash").flatMap((block) => block.trim().split("\n"))) {
    const [program, ...args] = command.split(" ");
    if (program !== "pagestone") continue;
    const { code, stderr } = await pagestone(args, { cwd });
    assert.equal(code, EXIT_CODES.ok, `${command}: ${stderr}`);
    assert.match(stderr, args[0] === "render" ? /^Template: .*\n$/ : /^$/, command);
  }
}

test("every template command of the guide to a template of your own works in its order", async () => {
  await inFolder((cwd) => follow(guide("own-template"), cwd));
});

test("the guide shows pictures of every example template, light enough for a page", () => {
  const text = guide("own-template");
  let bytes = 0;
  for (const { file } of TEMPLATE_IMAGES) {
    assert.ok(text.includes(`](../images/${file})`), file);
    bytes += statSync(new URL(file, DIRECTORY)).size;
  }
  assert.ok(bytes < 300 * 1024, `${String(bytes)} bytes`);
});

test("the files of the Word guide make a template that is right, with the logo on the left", async () => {
  await inFolder(async (cwd) => {
    const text = guide("word-template");
    const [design = "", manifest = ""] = blocks(text, "json").filter((code) =>
      code.startsWith("{"),
    );
    const made = await pagestone(["template", "new", "acme"], { cwd });
    assert.equal(made.code, EXIT_CODES.ok, made.stderr);
    writeFileSync(join(cwd, "acme", "design.json"), design);
    writeFileSync(join(cwd, "acme", "template.json"), manifest);
    const rest = text.slice(text.indexOf("## 3."));
    await follow(rest, cwd);
  });
});
