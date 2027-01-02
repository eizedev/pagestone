// The operator's default template (default-template.ts, folders.ts): read at the start and again when
// its files change, a broken one in its last good state, and without one a problem that says what
// does not print.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, test, type TestContext } from "node:test";
import { settingsFromObject } from "../../../src/engine/settings/check.ts";
import { loadSettings, reloadFolders } from "../../../src/engine/settings/folders.ts";
import { operatorProblems } from "../../../src/engine/settings/problems.ts";
import { LastGood } from "../../../src/engine/settings/last-good.ts";
import { renderOptionsOf } from "../../../src/engine/settings/options.ts";
import type { Settings } from "../../../src/engine/settings/settings.ts";
import { logoOf as logoIn } from "../../../src/engine/templates/look.ts";
import { accent, companyFolder, logoOf } from "../operator-design.ts";
import { QUARTERLY, templateFolder } from "../templates/own.ts";

/** The files of a test and the settings that name them. */
function company(t: TestContext) {
  const folder = companyFolder();
  const storage = mkdtempSync(join(tmpdir(), "pagestone-storage-"));
  t.after(() => {
    folder.remove();
    rmSync(storage, { recursive: true, force: true });
  });
  const layer = {
    ...folder.layer,
    storage: { dir: storage },
  };
  const load = async (useLastGood = false): Promise<Settings> => {
    const loaded = await loadSettings([settingsFromObject(layer, "the test")], { useLastGood });
    assert.ok("settings" in loaded, JSON.stringify(loaded));
    return loaded.settings;
  };
  return { ...folder, storage, load };
}

const said = (settings: Settings) =>
  operatorProblems(settings).map(
    ({ source, message, code }) => `${code ?? "none"}: ${source}: ${message}`,
  );

/** What a render gets of both files: the accent's first channel and the width of the logo's bar. */
function printed(settings: Settings) {
  const { look } = renderOptionsOf(settings).catalogue?.company ?? {};
  const { design } = look ?? {};
  const red = JSON.stringify(design ?? {}).match(/"components":\[([\d.]+)/)?.[1];
  const bar = Buffer.from(logoIn(look)?.content ?? "", "base64")
    .toString()
    .match(/<rect width="(\d+)"/)?.[1];
  return [red, bar];
}

suite("a start", () => {
  test("gives renders the design and the logo", async (t) => {
    const settings = await company(t).load();
    assert.deepEqual(printed(settings), ["1", "10"]);
    assert.deepEqual(said(settings), []);
  });

  test("with broken files loads, and names every problem and what does not print", async (t) => {
    const files = company(t);
    files.write("design", accent(2, 0, 0));
    files.write("logo", "no picture");
    const settings = await files.load();
    assert.deepEqual(printed(settings), [undefined, undefined]);
    const [logo = "", design = "", other = "", ...rest] = said(settings);
    assert.match(
      design,
      /^template-broken: templates\.dir, company\/design\.json at \/tokens\/color\/accent\/\$value\/components\/0: Is too large/,
    );
    assert.match(logo, /^template-broken: templates\.dir, company\/logo\.svg: /);
    assert.match(other, /^template-broken: templates\.default: .*No report prints until/);
    assert.deepEqual(rest, []);
    // the folder the operator keeps the files in stands in no problem
    assert.ok(!said(settings).join("").includes(files.dir));
  });
});

suite("a broken logo without a last good state", () => {
  const LINE =
    /^template-broken: templates\.dir, company\/logo\.svg: .* Only a cover, a header or a footer that shows it does not print\.$/;

  test("leaves the rest of the template in use, and is the one problem", async (t) => {
    const files = company(t);
    files.write("logo", "no picture");
    const settings = await files.load();
    assert.deepEqual(printed(settings), ["1", undefined]);
    const [line = "", ...rest] = said(settings);
    assert.match(line, LINE);
    assert.deepEqual(rest, []);
  });

  test("is not kept as a last good state, and goes with the file", async (t) => {
    const files = company(t);
    files.write("logo", "no picture");
    const settings = await files.load(true);
    await new LastGood(join(files.storage, "last-good")).keep(settings);
    assert.ok(!readdirSync(files.storage, { recursive: true }).join().includes("company"));
    rmSync(join(files.dir, "company/logo.svg"));
    const removed = await reloadFolders(settings);
    assert.deepEqual(said(removed.settings), []);
    assert.deepEqual(printed(removed.settings), ["1", undefined]);
  });

  test("the same one stays the same template when the files are read again", async (t) => {
    const files = company(t);
    files.write("logo", "no picture");
    const before = await files.load();
    const { settings } = await reloadFolders(before);
    assert.equal(settings.templates.catalogue?.company, before.templates.catalogue?.company);
    files.write("logo", logoOf(20));
    assert.deepEqual(printed((await reloadFolders(settings)).settings), ["1", "20"]);
  });
});

suite("a running server", () => {
  test("takes changes over", async (t) => {
    const files = company(t);
    const first = await files.load();
    files.write("design", accent(0.5, 0, 0));
    const { settings } = await reloadFolders(first);
    assert.deepEqual(printed(settings), ["0.5", "10"]);
  });

  test("keeps the last good state of a broken file until it is corrected", async (t) => {
    const files = company(t);
    let settings = await files.load();
    files.write("design", "{");
    files.write("logo", "no picture");
    ({ settings } = await reloadFolders(settings));
    assert.deepEqual(printed(settings), ["1", "10"]);
    assert.equal(said(settings).length, 2);
    for (const line of said(settings)) assert.match(line, /Its last good state still prints\.$/);
    files.write("design", accent(0, 0, 0));
    files.write("logo", logoOf(20));
    ({ settings } = await reloadFolders(settings));
    assert.deepEqual(printed(settings), ["0", "20"]);
    assert.deepEqual(said(settings), []);
  });

  test("with storage.dir, a restart with broken files prints the last good state", async (t) => {
    const files = company(t);
    await new LastGood(join(files.storage, "last-good")).keep(await files.load());
    files.write("design", "{");
    files.write("logo", "no picture");
    assert.deepEqual(printed(await files.load(true)), ["1", "10"]);
    // a command reads the files as they are
    assert.deepEqual(printed(await files.load()), [undefined, undefined]);
    // what was kept passes the same checks again: one that does not is none
    for (const file of readdirSync(files.storage, { recursive: true })) {
      if (/design\.json$/.test(file.toString()))
        writeFileSync(join(files.storage, file.toString()), "{");
    }
    assert.deepEqual(printed(await files.load(true)), [undefined, undefined]);
  });
});

suite("the default template", () => {
  const load = async (layer: object) => {
    const loaded = await loadSettings([settingsFromObject(layer, "the test")]);
    assert.ok("settings" in loaded, JSON.stringify(loaded));
    return loaded.settings;
  };

  test("is report unless set, and its name is no wrong setting when no template has it", async () => {
    assert.equal(renderOptionsOf(await load({})).defaultTemplate, "report");
    const settings = await load({ templates: { default: "reprot" } });
    assert.equal(renderOptionsOf(settings).defaultTemplate, "reprot");
    assert.match(
      said(settings).join("\n"),
      /^template-unknown: templates\.default: The operator's default template, reprot, does not exist\. Use one of: report, /,
    );
  });

  test("names a broken template of the folder", async (t) => {
    const own = templateFolder({ quarterly: { ...QUARTERLY, "template.json": "{" } });
    t.after(own.remove);
    const settings = await load({ templates: { dir: own.dir, default: "quarterly" } });
    const [, line = ""] = said(settings);
    assert.match(
      line,
      /^template-broken: templates\.default: The operator's default template, quarterly, is broken/,
    );
  });

  test("a name that cannot stand in a message is a wrong setting", async () => {
    for (const name of ["", "a\nb", "x".repeat(65)]) {
      const layer = settingsFromObject({ templates: { default: name } }, "the test");
      assert.ok("problems" in (await loadSettings([layer])), JSON.stringify(name));
    }
  });
});
