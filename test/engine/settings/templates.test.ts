// templates.dir: the folder of the operator's own templates, a setting like any other, read by
// loadSettings once the other settings are right, and given to every render by renderOptionsOf.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { builtinTemplates } from "../../../src/engine/templates/builtin.ts";
import { settingsFromEnvironment, settingsFromObject } from "../../../src/engine/settings/check.ts";
import { renderOptionsOf } from "../../../src/engine/settings/options.ts";
import { SETTINGS, settingsWith } from "../../../src/engine/settings/settings.ts";
import { loadSettings } from "../../../src/engine/settings/folders.ts";
import { folderProblems } from "../../../src/engine/settings/problems.ts";
import { QUARTERLY, templateFolder } from "../templates/own.ts";

test("templates.dir is a folder with its variable, none by default", async () => {
  const setting = SETTINGS.find(({ key }) => key === "templates.dir");
  assert.equal(setting?.kind, "folder");
  assert.equal(setting.variable, "PAGESTONE_TEMPLATES_DIR");
  assert.equal(setting.default, "");
  const loaded = await loadSettings([settingsFromEnvironment({})]);
  assert.ok("settings" in loaded);
  assert.deepEqual(loaded.settings.templates, {
    dir: "",
    default: "report",
    catalogue: builtinTemplates(),
    broken: [],
  });
});

test("offers the folder's templates beside the built-in ones, set in a variable or the file", async () => {
  const folder = templateFolder({ quarterly: QUARTERLY });
  try {
    for (const layer of [
      settingsFromEnvironment({ PAGESTONE_TEMPLATES_DIR: folder.dir }),
      settingsFromObject({ templates: { dir: folder.dir } }, "config.json"),
    ]) {
      const loaded = await loadSettings([layer]);
      assert.ok("settings" in loaded, JSON.stringify(loaded));
      const { catalogue } = renderOptionsOf(loaded.settings);
      assert.ok(catalogue !== undefined && Object.hasOwn(catalogue, "quarterly"));
      assert.ok(Object.hasOwn(catalogue, "report"));
    }
  } finally {
    folder.remove();
  }
});

test("a broken template stops no setting and names its file; a missing folder does", async () => {
  const folder = templateFolder({ quarterly: { ...QUARTERLY, "template.json": "[]" } });
  try {
    const loaded = await loadSettings([
      settingsFromEnvironment({ PAGESTONE_TEMPLATES_DIR: folder.dir }),
    ]);
    assert.ok("settings" in loaded);
    assert.deepEqual(
      folderProblems(loaded.settings).map(({ source, code }) => [source, code]),
      [["templates.dir, quarterly/template.json", "template-broken"]],
    );
    const missing = await loadSettings([
      settingsFromEnvironment({ PAGESTONE_TEMPLATES_DIR: `${folder.dir}/missing` }),
    ]);
    assert.deepEqual(missing, {
      problems: [{ source: "templates.dir", message: "The folder does not exist." }],
    });
  } finally {
    folder.remove();
  }
});

test("is read only once the other settings are right, and must be a folder's path", async () => {
  const wrong = await loadSettings([
    settingsFromEnvironment({
      PAGESTONE_TEMPLATES_DIR: "/nonexistent/templates",
      PAGESTONE_LIMITS_BUDGET_PAGES: "ten",
    }),
  ]);
  assert.ok("problems" in wrong);
  assert.deepEqual(
    wrong.problems.map(({ source }) => source),
    ["PAGESTONE_LIMITS_BUDGET_PAGES"],
  );
  const control = settingsFromEnvironment({ PAGESTONE_TEMPLATES_DIR: "tem\u0007plates" });
  assert.match(control.problems[0]?.message ?? "", /is not the path of a folder/);
});

test("renderOptionsOf refuses settings whose folder was not read", () => {
  assert.throws(
    () => renderOptionsOf(settingsWith({ "templates.dir": "/srv/templates" })),
    TypeError,
  );
  assert.equal(renderOptionsOf(settingsWith()).catalogue, undefined);
});

test("the problem the templates reference shows is what a wrong version gives", async () => {
  const page = readFileSync(
    new URL("../../../docs/reference/templates.md", import.meta.url),
    "utf8",
  );
  const shown = /```text\n[^\n]*\n([^\n]*)\n```/.exec(page.slice(page.indexOf("## Your own")))?.[1];
  const manifest = { ...(JSON.parse(QUARTERLY["template.json"] ?? "") as object), version: "1.0" };
  const folder = templateFolder({
    quarterly: { ...QUARTERLY, "template.json": JSON.stringify(manifest) },
  });
  try {
    const loaded = await loadSettings([
      settingsFromEnvironment({ PAGESTONE_TEMPLATES_DIR: folder.dir }),
    ]);
    assert.ok("settings" in loaded);
    const [problem] = folderProblems(loaded.settings);
    assert.equal(`  ${String(problem?.source)}: ${String(problem?.message)}`, shown);
  } finally {
    folder.remove();
  }
});
