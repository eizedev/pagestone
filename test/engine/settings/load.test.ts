// The configuration file on disk and the order of the sources: the file, then the environment,
// which wins. A file that cannot be used is a problem that names it, never a crash.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { CONFIG_BYTES, readSettings, resolveSettings } from "../../../src/engine/index.ts";
import { linesOf, settingsOf } from "./helpers.ts";

let dir = "";
before(() => {
  dir = mkdtempSync(join(tmpdir(), "pagestone-settings-"));
});
after(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A file in the test's folder with this content, by its path. */
function file(name: string, content: string | Uint8Array): string {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

test("reads the file, with its $schema; a variable wins over the file", async () => {
  const path = file(
    "config.json",
    JSON.stringify({ $schema: "x", limits: { budget: { pages: 5, images: 3 } } }),
  );
  const layers = await readSettings({ PAGESTONE_LIMITS_BUDGET_PAGES: "7" }, path);
  const { budget } = settingsOf(...layers);
  assert.deepEqual([budget.pages, budget.images], [7, 3]);
});

test("PAGESTONE_CONFIG names the file when none is given; the given one comes first", async () => {
  const named = file("named.json", '{ "limits": { "budget": { "pages": 11 } } }');
  const given = file("given.json", '{ "limits": { "budget": { "pages": 12 } } }');
  const env = { PAGESTONE_CONFIG: named };
  assert.equal(settingsOf(...(await readSettings(env))).budget.pages, 11);
  assert.equal(settingsOf(...(await readSettings(env, given))).budget.pages, 12);
});

test("without a file, or with an empty PAGESTONE_CONFIG, the environment alone", async () => {
  for (const env of [{}, { PAGESTONE_CONFIG: " " }]) {
    const layers = await readSettings(env);
    assert.equal(layers.length, 1);
    assert.ok("settings" in resolveSettings(layers));
  }
});

test("a file that cannot be used is one problem that names it", async () => {
  const missing = join(dir, "missing.json");
  const cases: [string, string][] = [
    [missing, "The file does not exist."],
    [file("broken.json", "{ limits: "), "The file is not valid JSON."],
    [
      file("latin1.json", new Uint8Array([0x7b, 0xe9, 0x7d])),
      "The file cannot be read as UTF-8 text.",
    ],
    [
      file("large.json", " ".repeat(CONFIG_BYTES + 1)),
      `The file has more than ${String(CONFIG_BYTES)} bytes.`,
    ],
    [dir, "The file is not a regular file."],
  ];
  for (const [path, message] of cases) {
    const [layer] = await readSettings({}, path);
    assert.ok(layer);
    assert.deepEqual(linesOf(layer), [`${path}: ${message}`], path);
  }
});

test(
  "a pipe is refused without waiting for a writer",
  { skip: process.platform === "win32" },
  async () => {
    const fifo = join(dir, "fifo.json");
    execFileSync("mkfifo", [fifo]);
    const [layer] = await readSettings({}, fifo);
    assert.ok(layer);
    assert.deepEqual(linesOf(layer), [`${fifo}: The file is not a regular file.`]);
  },
);

test("a relative path in the file counts from the file's folder, not the working folder", async () => {
  const path = file("paths.json", JSON.stringify({ templates: { dir: "templates" } }));
  const [layer] = await readSettings({}, path);
  assert.equal(layer?.values["templates.dir"], join(dir, "templates"));
});

test(
  "a configuration file behind a link counts from the link's folder, not the target's",
  { skip: process.platform === "win32" },
  async () => {
    mkdirSync(join(dir, "real"));
    mkdirSync(join(dir, "mounted"));
    file(join("real", "c.json"), JSON.stringify({ branding: { logo: "logo.png" } }));
    const link = join(dir, "mounted", "c.json");
    symlinkSync(join("..", "real", "c.json"), link);
    const [layer] = await readSettings({}, link);
    assert.equal(layer?.values["branding.logo"], join(dir, "mounted", "logo.png"));
  },
);
