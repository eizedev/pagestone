// Reading the operator's folders again (reloadFolders) and keeping their last good state for the next
// start (LastGood): each file counts for itself, and a broken one stays as it was.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test, type TestContext } from "node:test";
import { settingsFromObject } from "../../../src/engine/settings/check.ts";
import { loadSettings, reloadFolders } from "../../../src/engine/settings/folders.ts";
import { folderProblems } from "../../../src/engine/settings/problems.ts";
import { LastGood } from "../../../src/engine/settings/last-good.ts";
import type { Settings } from "../../../src/engine/settings/settings.ts";
import { ownTemplates } from "../../../src/engine/templates/builtin.ts";
import { monthly, reportFolder } from "../reports/own.ts";
import { QUARTERLY, quarterly, templateFolder } from "../templates/own.ts";

/** The example template at version `version`. */
const at = (version: string) =>
  quarterly({
    "template.json": (QUARTERLY["template.json"] ?? "").replace("1.0.0", version),
  });

/** A description with the text `description`, on `template` where one is given. */
const report = (description: string, template = "report") => ({
  ...monthly(),
  description,
  template,
});

/** Both folders, removed after the test, and what a test does with them. */
function folders(
  t: TestContext,
  templates: Parameters<typeof templateFolder>[0],
  reports: Record<string, unknown>,
) {
  const [own, described, storage] = [
    templateFolder(templates),
    reportFolder(reports),
    reportFolder({}),
  ];
  t.after(() => {
    for (const { remove } of [own, described, storage]) remove();
  });
  return {
    templates: own.dir,
    reports: described.dir,
    kept: join(storage.dir, "last-good"),
    load: async (useLastGood = false): Promise<Settings> => {
      const layer = {
        templates: { dir: own.dir },
        reports: { dir: described.dir },
        storage: { dir: storage.dir },
      };
      const loaded = await loadSettings([settingsFromObject(layer, "the test")], { useLastGood });
      assert.ok("settings" in loaded, JSON.stringify(loaded));
      return loaded.settings;
    },
    write: (file: string, content: unknown) => {
      const text = typeof content === "string" ? content : JSON.stringify(content);
      writeFileSync(join(described.dir, file), text);
    },
    template: (name: string, files: Record<string, string | Buffer>) => {
      mkdirSync(join(own.dir, name), { recursive: true });
      for (const [file, text] of Object.entries(files)) {
        writeFileSync(join(own.dir, name, file), text);
      }
    },
  };
}

/** What settings offer: each template with its version, each report with its description. */
const offered = ({ templates, reports }: Settings) => ({
  ...Object.fromEntries(
    Object.values(ownTemplates(templates.catalogue ?? {})).map(({ name, version }) => [
      name,
      version,
    ]),
  ),
  ...Object.fromEntries(
    Object.values(reports.stored ?? {}).map(({ name, description }) => [
      `r/${name}`,
      description.description,
    ]),
  ),
});

const problems = (settings: Settings) =>
  folderProblems(settings).map(({ source, message }) => `${source}: ${message}`);

test("takes over new, changed and removed files, and leaves the settings before as they were", async (t) => {
  const it = folders(
    t,
    { a: at("1.0.0"), gone: at("1.0.0") },
    { "a.json": report("1"), "gone.json": report("1"), "same.json": report("1") },
  );
  const before = await it.load();
  it.template("a", at("2.0.0"));
  it.template("new", at("1.0.0"));
  rmSync(join(it.templates, "gone"), { recursive: true });
  it.write("a.json", report("2"));
  it.write("new.json", report("1", "new"));
  rmSync(join(it.reports, "gone.json"));
  const { settings, untouched, again } = await reloadFolders(before);
  assert.deepEqual(offered(settings), {
    a: "2.0.0",
    new: "1.0.0",
    "r/a": "2",
    "r/new": "1",
    "r/same": "1",
  });
  assert.deepEqual([untouched, again, problems(settings)], [[], false, []]);
  assert.equal(offered(before).a, "1.0.0");
  // an unchanged one is the same object, which tells it from a changed one
  assert.equal(settings.reports.stored?.same, before.reports.stored?.same);
});

test("a broken file keeps its last good state, and the others count", async (t) => {
  const it = folders(
    t,
    { a: at("1.0.0"), b: at("1.0.0") },
    { "a.json": report("1"), "b.json": report("1") },
  );
  const before = await it.load();
  it.template("a", at("2"));
  it.template("b", at("2.0.0"));
  it.write("a.json", "{");
  it.write("b.json", report("2"));
  it.write("c.json", "{");
  const { settings } = await reloadFolders(before);
  assert.deepEqual(offered(settings), { a: "1.0.0", b: "2.0.0", "r/a": "1", "r/b": "2" });
  const [a, ra, rc] = problems(settings);
  assert.match(
    a ?? "",
    /^templates\.dir, a\/template\.json: .* Its last good state still prints\.$/,
  );
  assert.match(ra ?? "", /^reports\.dir, a\.json: .* Its last good state still prints\.$/);
  assert.match(rc ?? "", /^reports\.dir, c\.json: (?!.*last good)/);
  // and again from there: the last good state is not lost while the file stays broken
  const next = await reloadFolders(settings);
  assert.equal(offered(next.settings)["r/a"], "1");
});

test("a template that lost its files stays as it was, and so does an area that cannot be reached", async (t) => {
  const it = folders(
    t,
    { a: at("1.0.0"), b: at("1.0.0") },
    { "m/a.json": report("1"), "b.json": report("1") },
  );
  const before = await it.load();
  rmSync(join(it.templates, "a", "template.json"));
  rmSync(join(it.templates, "a", "quarterly.liquid"));
  renameSync(join(it.reports, "m"), join(it.reports, ".m"));
  const { settings } = await reloadFolders(before);
  assert.equal(offered(settings).a, "1.0.0");
  // an area that is gone took its reports with it
  assert.equal(offered(settings)["r/m/a"], undefined);
});

test("a report follows its template: gone, broken, and back", async (t) => {
  const it = folders(t, { a: at("1.0.0"), b: at("1.0.0") }, { "a.json": report("1", "a") });
  const before = await it.load();
  renameSync(join(it.templates, "a"), join(it.templates, ".a"));
  const gone = await reloadFolders(before);
  assert.deepEqual(offered(gone.settings), { b: "1.0.0" });
  assert.match(problems(gone.settings).join(), /a\.json at \/template: No template of this name/);
  renameSync(join(it.templates, ".a"), join(it.templates, "a"));
  assert.equal(offered((await reloadFolders(gone.settings)).settings)["r/a"], "1");
  // the report moves to a new template that is broken: the report before still prints
  it.template("c", at("1"));
  it.write("a.json", report("2", "c"));
  const moved = await reloadFolders(before);
  assert.equal(offered(moved.settings)["r/a"], "1");
});

test("a folder that is suddenly empty or gone changes nothing, and the other one counts", async (t) => {
  const it = folders(t, { a: at("1.0.0") }, { "a.json": report("1", "a") });
  const before = await it.load();
  renameSync(join(it.templates, "a"), join(it.templates, ".a"));
  it.write("a.json", report("2", "a"));
  const empty = await reloadFolders(before);
  assert.deepEqual(empty.untouched, [
    {
      source: "templates.dir",
      message: "The folder is empty.",
      hint: "If it is meant to be empty, restart the server.",
    },
  ]);
  assert.deepEqual(offered(empty.settings), { a: "1.0.0", "r/a": "2" });
  rmSync(it.templates, { recursive: true });
  const gone = await reloadFolders(empty.settings);
  assert.deepEqual(gone.untouched, [
    { source: "templates.dir", message: "The folder does not exist." },
  ]);
  assert.deepEqual(offered(gone.settings), { a: "1.0.0", "r/a": "2" });
});

test("a new file never pushes one that printed over the number a folder may hold", async (t) => {
  const many = Object.fromEntries(
    Array.from({ length: 256 }, (_, i) => [`r${String(i).padStart(3, "0")}.json`, report("1")]),
  );
  const it = folders(t, {}, many);
  const before = await it.load();
  it.write("a-first.json", report("1"));
  const { settings } = await reloadFolders(before);
  assert.equal(Object.keys(settings.reports.stored ?? {}).length, 256);
  assert.ok(settings.reports.stored?.r255);
  assert.match(problems(settings).join(), /by name from a-first\.json on/);
});

test("the last good state prints after a new start, and only where it was kept", async (t) => {
  const it = folders(
    t,
    { a: at("1.0.0"), b: at("1.0.0") },
    { "m/a.json": report("1", "a"), "b.json": report("1") },
  );
  const first = await it.load(true);
  const lastGood = new LastGood(it.kept);
  await lastGood.keep(first);
  it.template("a", at("2"));
  it.write("m/a.json", "{");
  it.write("b.json", report("2"));
  assert.deepEqual(offered(await it.load()), { b: "1.0.0", "r/b": "2" });
  const second = await it.load(true);
  assert.deepEqual(offered(second), { a: "1.0.0", b: "1.0.0", "r/b": "2", "r/m/a": "1" });
  assert.deepEqual(second.templates.catalogue?.a, first.templates.catalogue?.a);
  // kept again while the file is broken, and by a new process: still there for the start after
  await new LastGood(it.kept).keep(second);
  assert.equal(offered(await it.load(true))["r/m/a"], "1");
});

test("what is gone from a folder is not kept, but an empty folder removes nothing", async (t) => {
  const it = folders(t, { a: at("1.0.0") }, { "a.json": report("1"), "b.json": report("1") });
  const restart = async () => {
    await new LastGood(it.kept).keep(await it.load(true));
    return readdirSync(it.kept, { recursive: true })
      .map((path) => basename(String(path)))
      .filter((name) => /^[abc](\.json)?$/.test(name))
      .filter((name, index, all) => all.indexOf(name) === index)
      .sort();
  };
  assert.deepEqual(await restart(), ["a", "a.json", "b.json"]);
  rmSync(join(it.reports, "a.json"));
  assert.deepEqual(await restart(), ["a", "b.json"]);
  rmSync(join(it.reports, "b.json"));
  rmSync(join(it.templates, "a"), { recursive: true });
  assert.deepEqual(await restart(), ["a", "b.json"]);
  assert.deepEqual(offered(await it.load(true)), {});
  // once it holds files again, what it lacks goes
  it.write("c.json", report("1"));
  assert.deepEqual(await restart(), ["a", "c.json"]);
});

for (const back of ["at the next start", "while the server runs"]) {
  test(`a volume missing for one start and back ${back}: a broken file prints as before`, async (t) => {
    const it = folders(
      t,
      { x: at("1.0.0"), y: at("1.0.0") },
      { "m/a.json": report("1", "x"), "b.json": report("1") },
    );
    await new LastGood(it.kept).keep(await it.load(true));
    const dirs = [it.templates, it.reports];
    for (const dir of dirs) {
      renameSync(dir, `${dir}-away`);
      mkdirSync(dir);
    }
    const without = await it.load(true);
    await new LastGood(it.kept).keep(without);
    assert.deepEqual(offered(without), {});
    for (const dir of dirs) {
      rmSync(dir, { recursive: true });
      renameSync(`${dir}-away`, dir);
    }
    it.write("m/a.json", "{");
    it.template("x", { "template.json": "{" });
    const again =
      back === "at the next start" ? await it.load(true) : (await reloadFolders(without)).settings;
    assert.deepEqual(offered(again), { x: "1.0.0", y: "1.0.0", "r/b": "1", "r/m/a": "1" });
    assert.equal(problems(again).length, 2);
  });
}

test("a folder that is empty only while the server runs keeps its last good state", async (t) => {
  const it = folders(t, {}, { "a.json": report("1") });
  const first = await it.load(true);
  const lastGood = new LastGood(it.kept);
  await lastGood.keep(first);
  rmSync(join(it.reports, "a.json"));
  await lastGood.keep((await reloadFolders(first)).settings);
  it.write("a.json", "{");
  assert.deepEqual(offered(await it.load(true)), { "r/a": "1" });
});

test("servers with other folders share storage.dir without touching each other's state", async (t) => {
  const one = folders(t, { x: at("1.0.0") }, { "a.json": report("1"), "same.json": report("one") });
  const two = folders(t, { y: at("1.0.0") }, { "b.json": report("1"), "same.json": report("two") });
  await new LastGood(one.kept).keep(await one.load());
  await new LastGood(one.kept).keep(await two.load());
  one.write("a.json", "{");
  one.write("same.json", "{");
  one.template("x", { "template.json": "{" });
  const again = await one.load(true);
  assert.deepEqual(offered(again), { x: "1.0.0", "r/a": "1", "r/same": "one" });
});
