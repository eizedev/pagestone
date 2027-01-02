// The folder of reports.dir (docs/concepts/reports.md#the-folder): what it may hold, links as a
// ConfigMap's volume has them, and every problem of a broken description, named by its file and its
// place, beside the good ones.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REPORT_FOLDER_LIMITS } from "../../../src/engine/reports/folder.ts";
import type { ReportDescription } from "../../../src/engine/schema/types.ts";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import { settingsFromObject } from "../../../src/engine/settings/check.ts";
import { loadSettings } from "../../../src/engine/settings/folders.ts";
import { folderProblems } from "../../../src/engine/settings/problems.ts";
import { validateOptionsOf } from "../../../src/engine/settings/options.ts";
import { settingsWith } from "../../../src/engine/settings/settings.ts";
import { monthly, reportFolder } from "./own.ts";

const load = (dir: string) => loadSettings([settingsFromObject({ reports: { dir } }, "the test")]);

/** The names of the reports in `dir`. */
async function namesIn(dir: string): Promise<string[]> {
  const loaded = await load(dir);
  assert.ok("settings" in loaded, JSON.stringify(loaded));
  return Object.keys(loaded.settings.reports.stored ?? {});
}

/** The problems of the broken reports in `dir`, each as its source and message. */
async function brokenIn(dir: string): Promise<string[]> {
  const loaded = await load(dir);
  assert.ok("settings" in loaded, JSON.stringify(loaded));
  return folderProblems(loaded.settings).map(({ source, message }) => `${source}: ${message}`);
}

/** Those of a folder with these files, beside a good report, which is always read. */
async function problemsOf(files: Record<string, unknown>): Promise<string[]> {
  const folder = reportFolder({ "a-good.json": monthly(), ...files });
  try {
    assert.ok((await namesIn(folder.dir)).includes("a-good"));
    const lines = await brokenIn(folder.dir);
    assert.ok(!lines.join().includes(folder.dir), "no message names the folder's path");
    return lines;
  } finally {
    folder.remove();
  }
}

test("each file is a report by its name, in the order of the names", async () => {
  const folder = reportFolder({ "monthly.json": monthly(), "a.b-1.json": monthly() });
  try {
    assert.deepEqual(await namesIn(folder.dir), ["a.b-1", "monthly"]);
  } finally {
    folder.remove();
  }
  const none = await loadSettings([]);
  assert.ok("settings" in none);
  assert.deepEqual(Object.keys(none.settings.reports.stored ?? { unread: true }), []);
});

test("reads a folder of links into a hidden one, as Kubernetes mounts a ConfigMap", async () => {
  const folder = reportFolder({ "monthly.json": monthly(), ".notes": "skipped" });
  try {
    mkdirSync(join(folder.dir, "..2026_12_01"));
    renameSync(join(folder.dir, "monthly.json"), join(folder.dir, "..2026_12_01", "monthly.json"));
    symlinkSync("..2026_12_01", join(folder.dir, "..data"));
    symlinkSync(join("..data", "monthly.json"), join(folder.dir, "monthly.json"));
    assert.deepEqual(await namesIn(folder.dir), ["monthly"]);
  } finally {
    folder.remove();
  }
});

test("never reads a link out of the folder: its report is broken", async () => {
  const outside = reportFolder({ "secret.json": monthly() });
  const folder = reportFolder({ "good.json": monthly() });
  try {
    symlinkSync(join(outside.dir, "secret.json"), join(folder.dir, "linked.json"));
    symlinkSync(join(folder.dir, "gone"), join(folder.dir, "dangling.json"));
    assert.deepEqual(await namesIn(folder.dir), ["good"]);
    assert.deepEqual(await brokenIn(folder.dir), [
      "reports.dir, dangling.json: The file does not exist.",
      "reports.dir, linked.json: It is a link that leads out of reports.dir.",
    ]);
  } finally {
    outside.remove();
    folder.remove();
  }
});

test("leaves out a folder and any file that is no .json file, without a word", async () => {
  const folder = reportFolder({ "good.json": monthly(), "notes.md": "x", "good.json.bak": "{" });
  try {
    mkdirSync(join(folder.dir, "old"));
    mkdirSync(join(folder.dir, "Old reports.json"));
    assert.deepEqual(await namesIn(folder.dir), ["good"]);
    assert.deepEqual(await brokenIn(folder.dir), []);
  } finally {
    folder.remove();
  }
});

test("a file whose name no request could give is a broken report", async () => {
  assert.match((await problemsOf({ "Monthly.json": monthly() })).join(), /lower-case letter/);
  const long = `${"a".repeat(65)}.json`;
  assert.match((await problemsOf({ [long]: monthly() })).join(), /at most 64 characters/);
});

test("a folder that is missing or no folder is a wrong setting", async () => {
  const folder = reportFolder({ "a.json": monthly() });
  try {
    for (const [dir, message] of [
      ["gone", "The folder does not exist."],
      ["a.json", "It is not a folder."],
    ] as const) {
      const loaded = await load(join(folder.dir, dir));
      assert.ok("problems" in loaded);
      assert.deepEqual(loaded.problems, [{ source: "reports.dir", message }]);
    }
  } finally {
    folder.remove();
  }
});

test(
  "a folder that can be listed but not entered is a wrong setting",
  // Windows has no such permission, and root enters every folder
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    const folder = reportFolder({ "a.json": monthly() });
    chmodSync(folder.dir, 0o600);
    try {
      const loaded = await load(folder.dir);
      assert.ok("problems" in loaded);
      assert.match(JSON.stringify(loaded.problems), /"reports\.dir".*lacks the execute permission/);
    } finally {
      chmodSync(folder.dir, 0o700);
      folder.remove();
    }
  },
);

test("loads no more files, and none larger, than its limits, and says which it left", async () => {
  const most = REPORT_FOLDER_LIMITS.reports;
  const files = Object.fromEntries(
    Array.from({ length: most + 1 }, (_, i) => [`r${String(i).padStart(3, "0")}.json`, monthly()]),
  );
  assert.deepEqual(await problemsOf(files), [
    "reports.dir: The folder holds more than 256 reports: 2 files are not loaded, by name from r255.json on.",
  ]);
  // who asks for one of them is still told why
  const many = reportFolder(files);
  try {
    const loaded = await load(many.dir);
    assert.ok("settings" in loaded);
    const named = { schemaVersion: 1, report: `r${String(most)}` };
    const result = validateRequest(named, validateOptionsOf(loaded.settings));
    assert.ok(!result.valid);
    assert.deepEqual(
      result.errors.map(({ code, message }) => [code, message]),
      [
        [
          "report-broken",
          "The report on the server is broken: It is not loaded: the folder holds more than 256 reports.",
        ],
      ],
    );
  } finally {
    many.remove();
  }
  const large = " ".repeat(REPORT_FOLDER_LIMITS.reportBytes + 1);
  assert.match((await problemsOf({ "large.json": large })).join(), /more than 16777216 bytes\./);
  const full = " ".repeat(REPORT_FOLDER_LIMITS.reportBytes - 5000);
  const fill = Object.fromEntries(
    ["b", "c", "d", "e", "f"].map((name) => [`${name}.json`, JSON.stringify(monthly()) + full]),
  );
  // a smaller one after it still fits, and one over its own limit is told so, not the total
  const folder = reportFolder({ ...fill, "g.json": large, "small.json": monthly() });
  try {
    assert.deepEqual(await namesIn(folder.dir), ["b", "c", "d", "e", "small"]);
    const [full, large, ...more] = await brokenIn(folder.dir);
    assert.match(full ?? "", /f\.json: .*more than 67108864 bytes together/);
    assert.equal(large, "reports.dir, g.json: It has more than 16777216 bytes.");
    assert.deepEqual(more, []);
  } finally {
    folder.remove();
  }
});

/** The page's description with `change` made to it. */
function changed(change: (description: ReportDescription) => void): ReportDescription {
  const description = monthly();
  change(description);
  return description;
}

/** A description with placeholders in a title and a text block, and no `values`. */
const UNLISTED = changed(({ report }) => {
  delete report.values;
  report.title = "Report for {{customer}}";
  const blocks = [{ type: "text", format: "markdown", content: "In {{ month }}." }] as const;
  report.sections = [{ blocks: [...blocks] }];
});

/** Descriptions with a problem: what is wrong, the file, and what the problem says. */
const PROBLEMS: [string, unknown, RegExp][] = [
  ["an empty file", "", /^reports\.dir, m\.json: The file is empty\.$/],
  ["a syntax error", '{ "schemaVersion": 1,', /^reports\.dir, m\.json: The file /],
  [
    "no description",
    { ...monthly(), description: undefined },
    /m\.json at \/description: Is missing/,
  ],
  ["values", { ...monthly(), values: {} }, /m\.json at \/values: /],
  ["failOn", { ...monthly(), failOn: "warning" }, /m\.json at \/failOn: /],
  ["a name as its report", { ...monthly(), report: "other" }, /m\.json at \/report: /],
  [
    "content",
    changed(({ data }) => Object.assign(data?.[0] ?? {}, { content: "a\n1\n" })),
    /m\.json at \/data\/0\/content: /,
  ],
  [
    "an unknown template",
    { ...monthly(), template: "quarterly" },
    /m\.json at \/template: No template of this name\. Use one of: .*report/,
  ],
  [
    "a look of its own, which belongs into a template",
    { ...monthly(), tokens: { schemaVersion: 1, tokens: {} } },
    /m\.json at \/tokens: .*the look comes from a template\..*design\.json/,
  ],
  [
    "a wrong locale",
    { ...monthly(), locale: { tag: "xx" } },
    /m\.json at \/locale\/tag: The description's locale tag /,
  ],
  [
    "an undeclared placeholder",
    changed(({ report }) => (report.title = "For {{custmer}}")),
    /m\.json at \/report\/title: Uses a value .* Value "custmer"\. Declare/,
  ],
  [
    "a placeholder without a list of values",
    UNLISTED,
    /m\.json at \/report\/title: Uses a value, .* no list of `values`\. Value "customer"\. .*"values": \[\]/,
  ],
  [
    "a placeholder in a text block without a list of values",
    UNLISTED,
    /m\.json at \/report\/sections\/0\/blocks\/0\/content: Uses a value, .* Value "month"\./,
  ],
  [
    "a data set no one describes",
    changed((description) => delete description.data),
    /m\.json at \/report\/sections\/0\/blocks\/1\/data: .* the description does not have\. Data set "sla"\. .* the description's/,
  ],
  [
    "blocks that share no word for their value",
    changed(({ report }) => {
      const texts = { late: "Late." };
      const block = { type: "text", format: "markdown", content: { value: "status", texts } };
      report.sections[0]?.blocks.push(block as never);
    }),
    /m\.json at \/report\/sections\/0\/blocks\/2\/content\/texts: Shares no word/,
  ],
];

test("a description with a problem is broken, with its file and place", async () => {
  for (const [what, file, expected] of PROBLEMS) {
    const problems = await problemsOf({ "m.json": file });
    assert.ok(
      problems.some((line) => expected.test(line)),
      `${what}: ${problems.join("\n")}`,
    );
  }
});

test("an empty list of values says that braces are meant to print", async () => {
  const report = { ...UNLISTED.report, values: [] };
  const folder = reportFolder({ "m.json": { ...UNLISTED, report } });
  try {
    assert.deepEqual(await namesIn(folder.dir), ["m"]);
  } finally {
    folder.remove();
  }
  // a whole request prints them either way
  for (const sent of [UNLISTED.report, report]) {
    assert.ok(validateRequest({ schemaVersion: 1, report: sent }).valid);
  }
});

test("names every problem of a file at once", async () => {
  const problems = await problemsOf({ "m.json": { schemaVersion: 1, report: {} } });
  assert.ok(problems.length > 1, problems.join("\n"));
});

test("a change of the file after the reading changes nothing, and nothing can change a report", async () => {
  const folder = reportFolder({ "monthly.json": monthly() });
  try {
    const loaded = await load(folder.dir);
    assert.ok("settings" in loaded);
    writeFileSync(join(folder.dir, "monthly.json"), "{}");
    const stored = loaded.settings.reports.stored?.["monthly"];
    assert.equal(stored?.description.description, monthly().description);
    assert.ok(Object.isFrozen(stored.description.report.sections[0]?.blocks[0]));
  } finally {
    folder.remove();
  }
});

test("validateOptionsOf refuses settings whose folder was not read", () => {
  assert.throws(
    () => validateOptionsOf(settingsWith({ "reports.dir": "/srv/reports" })),
    /reports\.dir is not read yet/,
  );
});
