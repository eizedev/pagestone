// pagestone example: writes an example's files, says what each is and the command that prints it,
// and never replaces a file. The command it names is run here as printed, up to the PDF.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { EXAMPLES } from "../../src/engine/index.ts";
import { namesPagestone, pagestone, problem, scratch } from "./run.ts";

const NAMES = EXAMPLES.map(({ name }) => name);
const source = (file: string) => readFileSync(new URL(`../../examples/${file}`, import.meta.url));

/** Runs `work` in a fresh folder, removed afterwards. */
async function inFolder(work: (dir: string) => Promise<void>): Promise<void> {
  const { dir, remove } = scratch();
  try {
    await work(dir);
  } finally {
    remove();
  }
}

test("without a name, writes the showcase, and the command it names prints it", async () => {
  await inFolder(async (cwd) => {
    const written = await pagestone(["example"], { cwd });
    assert.equal(written.code, EXIT_CODES.ok, written.stderr);
    assert.deepEqual(readdirSync(cwd).sort(), ["showcase.csv", "showcase.json"]);
    for (const file of readdirSync(cwd)) {
      assert.deepEqual(readFileSync(join(cwd, file)), source(file), file);
    }
    const text = written.stdout.toString();
    assert.match(text, /^ {2}showcase\.csv +the data: /m);
    const next = /^ {2}pagestone (render .*)$/m.exec(text)?.[1] ?? "";
    const printed = await pagestone(next.split(" "), { cwd });
    assert.equal(printed.code, EXIT_CODES.ok, printed.stderr);
    assert.equal(printed.stderr, "", "the showcase prints without a warning");
    assert.equal(readFileSync(join(cwd, "showcase.pdf")).subarray(0, 5).toString(), "%PDF-");
  });
});

test("writes each example by its name, and --json names its files and the next command", async () => {
  await inFolder(async (cwd) => {
    for (const { name, files } of EXAMPLES) {
      const written = await pagestone(["example", name, "--json"], { cwd });
      const answer = JSON.parse(written.stdout.toString()) as Record<string, unknown>;
      assert.deepEqual(answer["files"], Object.keys(files), name);
      assert.equal(answer["example"], name);
      assert.match(String(answer["next"]), new RegExp(`^pagestone render ${name}\\.json `));
      for (const file of Object.keys(files)) assert.ok(existsSync(join(cwd, file)), file);
    }
  });
});

test("replaces no file, and writes none when one of them is there", async () => {
  await inFolder(async (cwd) => {
    writeFileSync(join(cwd, "showcase.json"), "mine");
    const refused = await pagestone(["example", "--json"], { cwd });
    assert.equal(refused.code, EXIT_CODES.file);
    assert.equal(problem(refused.stderr).code, "file-exists");
    assert.deepEqual(readdirSync(cwd), ["showcase.json"]);
    assert.equal(readFileSync(join(cwd, "showcase.json"), "utf8"), "mine");
  });
});

test("writes nothing through a link that stands in a file's place", async () => {
  await inFolder(async (cwd) => {
    symlinkSync("elsewhere.json", join(cwd, "invoice.json"));
    const refused = await pagestone(["example", "invoice", "--json"], { cwd });
    assert.equal(problem(refused.stderr).code, "file-exists");
    assert.ok(!existsSync(join(cwd, "elsewhere.json")));
  });
});

test("--list names every example and writes nothing", async () => {
  await inFolder(async (cwd) => {
    const text = (await pagestone(["example", "--list"], { cwd })).stdout.toString();
    for (const name of NAMES) assert.match(text, new RegExp(`^ {2}${name} `, "m"));
    const json = await pagestone(["example", "--list", "--json"], { cwd });
    const { examples } = JSON.parse(json.stdout.toString()) as { examples: { name: string }[] };
    assert.deepEqual(
      examples.map(({ name }) => name),
      NAMES,
    );
    assert.deepEqual(readdirSync(cwd), []);
  });
});

test("a name that is no example is wrong usage, and the hint names those there are", async () => {
  await inFolder(async (cwd) => {
    for (const args of [["nope"], ["__proto__"], ["report", "sla"], ["--list", "report"]]) {
      const refused = await pagestone(["example", ...args, "--json"], { cwd });
      assert.equal(refused.code, EXIT_CODES.usage, args.join(" "));
    }
    const unknown = problem((await pagestone(["example", "nope", "--json"], { cwd })).stderr);
    for (const name of NAMES) assert.ok(unknown.hint?.includes(name), name);
    assert.deepEqual(readdirSync(cwd), []);
  });
});

test("under another name, neither the output nor the help names Pagestone", async () => {
  await inFolder(async (cwd) => {
    const env = { PAGESTONE_BRANDING_NAME: "Acme Reports" };
    for (const args of [["example"], ["example", "--list"], ["example", "--help"]]) {
      const { stdout } = await pagestone(args, { cwd, env });
      assert.ok(!namesPagestone(stdout.toString()), stdout.toString());
    }
  });
});
