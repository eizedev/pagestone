// The areas of reports.dir (docs/concepts/reports.md#the-folder): a folder in it, whose name comes
// first in the names of its reports.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import { settingsFromObject } from "../../../src/engine/settings/check.ts";
import { loadSettings } from "../../../src/engine/settings/folders.ts";
import { folderProblems } from "../../../src/engine/settings/problems.ts";
import { reportNamed } from "../../../src/engine/reports/name.ts";
import { validateOptionsOf } from "../../../src/engine/settings/options.ts";
import { monthly, NAMED, reportFolder } from "./own.ts";

/** What the folder `dir` gives: the names of its reports, and its problems. */
async function read(dir: string) {
  const loaded = await loadSettings([settingsFromObject({ reports: { dir } }, "the test")]);
  assert.ok("settings" in loaded, JSON.stringify(loaded));
  const { settings } = loaded;
  return {
    settings,
    names: Object.keys(settings.reports.stored ?? {}),
    problems: folderProblems(settings).map(({ source, message }) => `${source}: ${message}`),
  };
}

test("a report in a folder has the folder's name first, and a request names it so", async () => {
  const folder = reportFolder({
    "sla.json": monthly(),
    "monitoring/sla.json": monthly(),
    "monitoring/notes.md": "x",
    "monitoring/deeper/sla.json": monthly(),
    ".drafts/sla.json": "{",
  });
  try {
    const { settings, names, problems } = await read(folder.dir);
    assert.deepEqual(names, ["monitoring/sla", "sla"]);
    assert.deepEqual(problems, []);
    const named = validateRequest(
      { ...NAMED, report: "monitoring/sla" },
      validateOptionsOf(settings),
    );
    assert.ok(named.valid, JSON.stringify(named));
    for (const report of ["monitoring/gone", "monitoring", "monitoring/deeper/sla"]) {
      const result = validateRequest({ ...NAMED, report }, validateOptionsOf(settings));
      assert.ok(!result.valid, report);
    }
  } finally {
    folder.remove();
  }
});

test("a broken report in an area is named by its path, and a request for it says why", async () => {
  const folder = reportFolder({ "monitoring/sla.json": "{", "monitoring/Big.json": monthly() });
  try {
    const { settings, problems } = await read(folder.dir);
    assert.match(problems[0] ?? "", /^reports\.dir, monitoring\/Big\.json: A report's name/);
    assert.match(problems[1] ?? "", /^reports\.dir, monitoring\/sla\.json: /);
    const result = validateRequest(
      { ...NAMED, report: "monitoring/sla" },
      validateOptionsOf(settings),
    );
    assert.ok(!result.valid);
    assert.deepEqual(
      result.errors.map(({ code }) => code),
      ["report-broken"],
    );
  } finally {
    folder.remove();
  }
});

test("a folder whose name is no area's is one problem, and none without a report in it", async () => {
  const folder = reportFolder({
    "Monitoring/a.json": monthly(),
    "Monitoring/b.json": monthly(),
    "lost+found/x": "",
  });
  try {
    const { names, problems } = await read(folder.dir);
    assert.deepEqual(names, []);
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? "", /^reports\.dir, Monitoring: An area's name/);
  } finally {
    folder.remove();
  }
});

test(
  "an area that cannot be read is a problem that a request for one of its reports gets",
  // Windows has no such permission, and root enters every folder
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    const folder = reportFolder({ "sla.json": monthly(), "monitoring/sla.json": monthly() });
    const area = join(folder.dir, "monitoring");
    // a disk has one that only root may enter: no area, so no problem
    const lost = join(folder.dir, "lost+found");
    mkdirSync(lost);
    for (const dir of [area, lost]) chmodSync(dir, 0o000);
    try {
      const { settings, names, problems } = await read(folder.dir);
      assert.deepEqual(names, ["sla"]);
      assert.deepEqual(problems, ["reports.dir, monitoring: The folder cannot be read."]);
      const result = validateRequest(
        { ...NAMED, report: "monitoring/sla" },
        validateOptionsOf(settings),
      );
      assert.ok(!result.valid);
      assert.equal(result.errors[0]?.code, "report-broken");
      // the log takes the name of a report only from the operator, and this one is the caller's
      assert.equal(result.report, undefined);
    } finally {
      for (const dir of [area, lost]) chmodSync(dir, 0o700);
      folder.remove();
    }
  },
);

test("versions is no report's name, but may be an area's", async () => {
  const folder = reportFolder({
    "versions.json": monthly(),
    "a/versions.json": monthly(),
    "versions/a.json": monthly(),
  });
  try {
    const { names, problems } = await read(folder.dir);
    assert.deepEqual(names, ["versions/a"]);
    assert.equal(problems.length, 2);
    for (const problem of problems) assert.match(problem, /The name versions is reserved\.$/);
  } finally {
    folder.remove();
  }
});

test("only what can be a report's name is looked up", () => {
  const named = (report: unknown) => reportNamed({ schemaVersion: 1, report });
  assert.equal(named("monitoring/sla"), "monitoring/sla");
  assert.equal(named("a".repeat(64)), "a".repeat(64));
  for (const report of [
    "",
    "/a",
    "a/",
    "a/b/c",
    "../a",
    "a/../b",
    "A",
    "a".repeat(65),
    "a/versions",
    {},
  ]) {
    assert.equal(named(report), undefined, JSON.stringify(report));
  }
});
