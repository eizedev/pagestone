// The guide to a template (docs/getting-started/own-template.md), as a reader follows it: its commands
// work in their order and print without a warning.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { inFolder, pagestone } from "./run.ts";

const guide = (name: string) =>
  readFileSync(new URL(`../../docs/getting-started/${name}.md`, import.meta.url), "utf8");

/** The code blocks of `language` in `text`, in order. */
const blocks = (text: string, language: string) =>
  [...text.matchAll(new RegExp(`^\`\`\`${language}\\n([^]*?)^\`\`\`$`, "gm"))].map(
    ([, code = ""]) => code,
  );

/** Runs each command of the guide that makes, prints or checks a template, in its order. */
async function follow(text: string, cwd: string): Promise<void> {
  for (const command of blocks(text, "bash").flatMap((block) => block.trim().split("\n"))) {
    const [program, ...args] = command.split(" ");
    if (program !== "pagestone" || args[0] !== "template") continue;
    const { code, stderr } = await pagestone(args, { cwd });
    assert.equal(code, EXIT_CODES.ok, `${command}: ${stderr}`);
    assert.equal(stderr, "", command);
  }
}

test("every template command of the guide to a template of your own works in its order", async () => {
  await inFolder((cwd) => follow(guide("own-template"), cwd));
});
