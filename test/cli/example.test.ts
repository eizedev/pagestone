// pagestone example: writes an example's files, says what each is and the command that prints it,
// and never replaces a file. The command it names is run here as printed, up to the PDF.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { EXAMPLES } from "../../src/engine/index.ts";
import { BIN, namesPagestone, pagestone, problem, scratch } from "./run.ts";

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

test("says that the first render downloads the browser, only where it is missing, and what does not follow the data file", async () => {
  await inFolder(async (cwd) => {
    const missing = { PLAYWRIGHT_BROWSERS_PATH: join(cwd, "none") };
    const without = (await pagestone(["example"], { cwd, env: missing })).stdout.toString();
    assert.match(without, /^The print browser is missing: the first render downloads it/m);
    assert.match(without, /^Key figures and texts stand in showcase\.json: .* showcase\.csv\.$/m);
    rmSync(join(cwd, "showcase.csv"));
    rmSync(join(cwd, "showcase.json"));
    const installed = (await pagestone(["example"], { cwd })).stdout.toString();
    assert.doesNotMatch(installed, /downloads/);
    const invoice = (await pagestone(["example", "invoice"], { cwd })).stdout.toString();
    assert.doesNotMatch(invoice, /do not follow/, "it has no data file");
  });
});

test("replaces no file, and writes none when one of them is there", async () => {
  await inFolder(async (cwd) => {
    writeFileSync(join(cwd, "showcase.json"), "mine");
    const refused = await pagestone(["example", "--json"], { cwd });
    assert.equal(refused.code, EXIT_CODES.file);
    writeFileSync(join(cwd, "showcase.pdf"), "mine");
    writeFileSync(join(cwd, "showcase.csv"), "mine");
    const all = problem((await pagestone(["example", "--json"], { cwd })).stderr);
    assert.match(all.message ?? "", /^showcase\.csv, showcase\.json and showcase\.pdf are already/);
    for (const file of ["showcase.csv", "showcase.pdf"]) rmSync(join(cwd, file));
    assert.equal(problem(refused.stderr).code, "file-exists");
    assert.deepEqual(readdirSync(cwd), ["showcase.json"]);
    assert.equal(readFileSync(join(cwd, "showcase.json"), "utf8"), "mine");
  });
});

test("writes nothing where the command it names would write over a PDF", async () => {
  await inFolder(async (cwd) => {
    writeFileSync(join(cwd, "invoice.pdf"), "mine");
    const refused = await pagestone(["example", "invoice", "--json"], { cwd });
    assert.equal(problem(refused.stderr).code, "file-exists");
    assert.deepEqual(readdirSync(cwd), ["invoice.pdf"]);
  });
});

test(
  "leaves no file behind when one cannot be written whole",
  { skip: process.platform === "win32" && "no limit on the size of a file" },
  async () => {
    await inFolder((cwd) => {
      // the shell's smallest limit holds showcase.csv and stops showcase.json midway
      const limited = 'ulimit -f 1; exec "$0" "$@"';
      const args = ["-c", limited, process.execPath, BIN, "example", "--json"];
      const { status, stderr } = spawnSync("sh", args, { cwd, encoding: "utf8" });
      assert.equal(status, EXIT_CODES.file, stderr);
      assert.equal(problem(stderr).code, "file-unwritable");
      assert.deepEqual(readdirSync(cwd), []);
      return Promise.resolve();
    });
  },
);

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

test("under another name, neither the output nor a written file names Pagestone", async () => {
  await inFolder(async (cwd) => {
    const env = {
      PAGESTONE_BRANDING_NAME: "Acme Reports",
      PAGESTONE_BRANDING_SCHEMA_BASE_URL: "https://reports.example/schemas/",
    };
    for (const args of [["example"], ["example", "--list"], ["example", "--help"]]) {
      const { stdout } = await pagestone(args, { cwd, env });
      assert.ok(!namesPagestone(stdout.toString()), stdout.toString());
    }
    const request = readFileSync(join(cwd, "showcase.json"), "utf8");
    assert.match(request, /"\$schema": "https:\/\/reports\.example\/schemas\/request-1\.json"/);
    assert.ok(!namesPagestone(request));
  });
});
