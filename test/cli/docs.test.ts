// The command line's page: its exit codes, options and codes are the ones the command has, and
// its example error is what the command writes for the request the page shows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { helpText } from "../../src/cli/help.ts";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { codeEntry } from "../../src/engine/index.ts";
import { jsonBlocks, read } from "../engine/docs-pages.ts";
import { pagestone } from "./run.ts";

const PAGE = "docs/reference/cli.md";

/** The rows of the table under a heading of the page, as cells. */
async function table(heading: string): Promise<string[][]> {
  const page = await read(PAGE);
  const section = page.split(`## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  return section
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| ---"))
    .slice(1)
    .map((line) => line.split(" | ").map((cell) => cell.replace(/^\| |\s*\|$/g, "")));
}

test("the page lists every exit code, in order", async () => {
  const rows = await table("Exit codes");
  assert.deepEqual(
    rows.map(([code]) => Number(code)),
    Object.values(EXIT_CODES),
  );
});

test("the page lists every option of the help", async () => {
  const listed = (await table("Options")).map(([option]) => option).join(" ");
  const help = [
    "overview",
    "example",
    "render",
    "validate",
    "explain",
    "install-browser",
    "token",
  ] as const;
  const options = new Set(
    help.flatMap((topic) => helpText(topic, "x").match(/--[a-z][a-z-]*/g) ?? []),
  );
  for (const option of options) assert.ok(listed.includes(`\`${option}`), option);
});

test("the catalogue of codes explains every code the command line gives itself", () => {
  const source = ["problems.ts", "files.ts", "commands.ts", "browser.ts", "explain.ts"]
    .map((file) => readFileSync(new URL(`../../src/cli/${file}`, import.meta.url), "utf8"))
    .join("\n");
  const used = new Set(
    [...source.matchAll(/(?:code: |fileError\(\s*)"([a-z-]+)"/g)].map(([, code]) => code),
  );
  assert.ok(used.size > 5, [...used].join(", "));
  for (const code of used) {
    assert.ok(codeEntry(code ?? ""), `${String(code)} in the catalogue`);
  }
});

test("the example error is what validate writes for an invalid request", async () => {
  const [example] = await jsonBlocks(PAGE);
  const request = { schemaVersion: 1, report: { schemaVersion: 1, sections: [{}] } };
  // from standard input, so no file is needed: only the name in the message differs
  const fromStdin = await pagestone(["validate", "--json"], { stdin: JSON.stringify(request) });
  const written = JSON.parse(fromStdin.stderr) as { message: string };
  assert.deepEqual(
    { ...written, message: written.message.replace("Standard input", "request.json") },
    example,
  );
});
