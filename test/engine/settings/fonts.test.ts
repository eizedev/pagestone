// The operator's fonts in the settings (folders.ts, last-good.ts, problems.ts): each file keeps its
// last good state, also over a restart, and one that a template in its last good state needs prints on
// after its file is gone.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { suite, test, type TestContext } from "node:test";
import { settingsFromObject, type SettingsProblem } from "../../../src/engine/settings/check.ts";
import { loadSettings, reloadFolders } from "../../../src/engine/settings/folders.ts";
import { LastGood } from "../../../src/engine/settings/last-good.ts";
import { renderOptionsOf } from "../../../src/engine/settings/options.ts";
import { fontNotes, operatorProblems } from "../../../src/engine/settings/problems.ts";
import { settingsWith, type Settings } from "../../../src/engine/settings/settings.ts";
import { BOXES, fontFile, fontFolder, inFont } from "../fonts/own.ts";
import { companyFolder } from "../operator-design.ts";

const BOTH = ["boxes-regular.ttf", "boxes-bold.ttf"] as const;

/** A folder of fonts with a design that names them, and a storage folder. */
function company(t: TestContext, files: readonly string[] = BOTH, design: unknown = inFont(BOXES)) {
  const [fonts, storage, look] = [fontFolder(...files), fontFolder(), companyFolder(design)];
  t.after(() => {
    for (const { remove } of [fonts, storage, look]) remove();
  });
  const layer = {
    fonts: { dir: fonts.dir },
    ...look.layer,
    storage: { dir: storage.dir },
  };
  return {
    ...fonts,
    writeDesign: (content: unknown) => {
      look.write("design", content);
    },
    kept: new LastGood(join(storage.dir, "last-good")),
    load: async (useLastGood = false): Promise<Settings> => {
      const loaded = await loadSettings([settingsFromObject(layer, "the test")], { useLastGood });
      assert.ok("settings" in loaded, JSON.stringify(loaded));
      return loaded.settings;
    },
  };
}

const textOf = ({ source, message }: SettingsProblem) => `${source}: ${message}`;
const said = (settings: Settings) => operatorProblems(settings).map(textOf);

/** The names of the font files a render gets. */
const offered = (settings: Settings) => Object.keys(renderOptionsOf(settings).fonts ?? {});

suite("the operator's fonts at a start", () => {
  test("go to every render", async (t) => {
    const settings = await company(t).load();
    assert.deepEqual(said(settings), []);
    assert.deepEqual(offered(settings), BOTH.toSorted());
    assert.deepEqual(fontNotes(settings), []);
  });

  test("that were never read are an error, not a render without them", () => {
    assert.throws(() => renderOptionsOf(settingsWith({ "fonts.dir": "/srv/fonts" })), /fonts\.dir/);
  });

  test("whose folder is missing stop a command", async () => {
    const layer = settingsFromObject({ fonts: { dir: "/nowhere/fonts" } }, "the test");
    assert.deepEqual(await loadSettings([layer]), {
      problems: [{ source: "fonts.dir", message: "The folder does not exist." }],
    });
  });

  test("break the template whose design names one no file has, with the files that cannot be used", async (t) => {
    const settings = await company(t, ["boxes-variable.ttf"], inFont("Boxes Variable")).load();
    assert.deepEqual(offered(settings), []);
    const [design = "", font = "", standard = "", ...rest] = said(settings);
    assert.match(
      design,
      /^templates\.dir, company\/design\.json at \/tokens\/font\/family\/body: .*Boxes Variable.*boxes-variable\.ttf: It is a variable font/,
    );
    assert.match(font, /^fonts\.dir, boxes-variable\.ttf: It is a variable font/);
    assert.match(standard, /^templates\.default: .*No report prints/);
    assert.deepEqual(rest, []);
  });

  test("are noted where a weight is missing", async (t) => {
    const settings = await company(t, ["boxes-regular.ttf"]).load();
    assert.deepEqual(fontNotes(settings).map(textOf), [
      "fonts.dir: The font Boxes TTF has no bold file, so bold text prints in its regular one, thickened.",
    ]);
  });
});

suite("the operator's fonts while a server runs", () => {
  test("a broken file stays as it was, also over a restart, until it is corrected", async (t) => {
    const own = company(t);
    const before = await own.load();
    await own.kept.keep(before);
    own.write("boxes-regular.ttf", "no font");
    const broken = await reloadFolders(before);
    const problem =
      "fonts.dir, boxes-regular.ttf: It is no TTF, OTF, WOFF or WOFF2 font. Its last good state still prints.";
    assert.deepEqual(said(broken.settings), [problem]);
    await own.kept.keep(broken.settings);
    const again = await own.load(true);
    assert.deepEqual([said(again), offered(again)], [[problem], BOTH.toSorted()]);
    own.write("boxes-regular.ttf", fontFile("boxes-regular.ttf"));
    assert.deepEqual(said((await reloadFolders(again)).settings), []);
    // a command has no state before
    own.write("boxes-regular.ttf", "no font");
    assert.deepEqual(offered(await own.load()), ["boxes-bold.ttf"]);
  });
});

suite("a font file that is removed", () => {
  test("prints on while a template in its last good state needs it", async (t) => {
    const own = company(t, [...BOTH, "boxes-regular.otf"]);
    const before = await own.load();
    await own.kept.keep(before);
    for (const name of BOTH) own.removeFile(name);
    const gone = (await reloadFolders(before)).settings;
    assert.deepEqual(offered(gone), [...BOTH, "boxes-regular.otf"].toSorted());
    assert.deepEqual(said(gone).slice(1), [
      "fonts.dir, boxes-bold.ttf: The file is gone. Its last good state still prints.",
      "fonts.dir, boxes-regular.ttf: The file is gone. Its last good state still prints.",
    ]);
    await own.kept.keep(gone);
    assert.deepEqual(offered(await own.load(true)), offered(gone));
    own.writeDesign(inFont("Boxes OTF"));
    const changed = (await reloadFolders(gone)).settings;
    assert.deepEqual([said(changed), offered(changed)], [[], ["boxes-regular.otf"]]);
  });

  test("is gone when every template prints without it", async (t) => {
    const own = company(t);
    const before = await own.load();
    own.removeFile("boxes-bold.ttf");
    const { settings } = await reloadFolders(before);
    assert.deepEqual([said(settings), offered(settings)], [[], ["boxes-regular.ttf"]]);
  });

  test("a folder that is suddenly empty stays whole as it was", async (t) => {
    const own = company(t);
    const before = await own.load();
    for (const name of BOTH) own.removeFile(name);
    const { settings, untouched } = await reloadFolders(before);
    assert.deepEqual(
      untouched.map(({ source }) => source),
      ["fonts.dir"],
    );
    assert.deepEqual([said(settings), offered(settings)], [[], BOTH.toSorted()]);
  });
});

suite("the folder of the operator's fonts, missing when a server starts", () => {
  test("prints what was kept, and keeps it", async (t) => {
    const own = company(t);
    await own.kept.keep(await own.load());
    own.remove();
    const problem = "fonts.dir: The folder does not exist.";
    const missing = await own.load(true);
    assert.deepEqual(
      [said(missing), offered(missing)],
      [[`${problem} Its last good state still prints.`], BOTH.toSorted()],
    );
    // a kept state that could not be read this time is not removed
    await own.kept.keep({ ...missing, fonts: { ...missing.fonts, files: {} } });
    const still = await reloadFolders(await own.load(true));
    assert.deepEqual([still.untouched, offered(still.settings)], [[], BOTH.toSorted()]);
    mkdirSync(own.dir);
    for (const name of BOTH) own.write(name, fontFile(name));
    const back = (await reloadFolders(still.settings)).settings;
    assert.deepEqual([said(back), offered(back)], [[], BOTH.toSorted()]);
  });

  test("with nothing kept, breaks the template that needs it, until the font is back", async (t) => {
    const own = company(t);
    own.remove();
    const missing = await own.load(true);
    assert.deepEqual(offered(missing), []);
    const [design = "", font] = said(missing);
    assert.match(design, /^templates\.dir, .* fonts\.dir: The folder does not exist\.$/);
    assert.equal(font, "fonts.dir: The folder does not exist.");
    // back, but still empty: the reason is another one now
    mkdirSync(own.dir);
    const empty = (await reloadFolders(missing)).settings;
    assert.match(said(empty).join("\n"), /starts with the font Boxes TTF/);
    assert.ok(!said(empty).join("\n").includes("The folder does not exist"));
    for (const name of BOTH) own.write(name, fontFile(name));
    const back = (await reloadFolders(empty)).settings;
    assert.deepEqual([said(back), offered(back)], [[], BOTH.toSorted()]);
  });
});
