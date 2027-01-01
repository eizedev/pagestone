// The operator's design, logo and default template (operator-files.ts, folders.ts): read at the
// start and again when they change, a broken one in its last good state, and without one a problem
// that says what does not print.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, test, type TestContext } from "node:test";
import { settingsFromObject } from "../../../src/engine/settings/check.ts";
import { loadSettings, reloadFolders } from "../../../src/engine/settings/folders.ts";
import { operatorProblems } from "../../../src/engine/settings/problems.ts";
import { LastGood } from "../../../src/engine/settings/last-good.ts";
import { renderOptionsOf, validateOptionsOf } from "../../../src/engine/settings/options.ts";
import type { Settings } from "../../../src/engine/settings/settings.ts";
import { DESIGN_FILE_BYTES } from "../../../src/engine/tokens/design-file.ts";
import { accent, colour, companyFolder, designOf, logoOf } from "../operator-design.ts";
import { QUARTERLY, templateFolder } from "../templates/own.ts";
import { settingsOf } from "./helpers.ts";

/** The files of a test and the settings that name them. */
function company(t: TestContext) {
  const folder = companyFolder();
  const storage = mkdtempSync(join(tmpdir(), "pagestone-storage-"));
  t.after(() => {
    folder.remove();
    rmSync(storage, { recursive: true, force: true });
  });
  const layer = {
    design: { file: folder.design },
    branding: { logo: folder.logo },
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

/** What a render gets of both files: the accent's first channel and the width of the logo's bar, or the codes. */
function printed(settings: Settings) {
  const { design, logo, brokenDesign, brokenLogo } = renderOptionsOf(settings);
  const red = JSON.stringify(design ?? {}).match(/"components":\[([\d.]+)/)?.[1];
  const bar = Buffer.from(logo?.content ?? "", "base64")
    .toString()
    .match(/<rect width="(\d+)"/)?.[1];
  return [red ?? brokenDesign?.code, bar ?? brokenLogo?.code];
}

suite("a start", () => {
  test("gives renders and checks the design and the logo", async (t) => {
    const settings = await company(t).load();
    assert.deepEqual(printed(settings), ["1", "10"]);
    assert.equal(validateOptionsOf(settings).design, settings.design.value);
    assert.deepEqual(said(settings), []);
  });

  test("with broken files loads, and names what does not print", async (t) => {
    const files = company(t);
    files.write("design", accent(2, 0, 0));
    files.write("logo", "no picture");
    const settings = await files.load();
    assert.deepEqual(printed(settings), ["design-broken", "branding-invalid"]);
    const [design = "", logo = "", ...rest] = said(settings);
    assert.match(
      design,
      /^design-broken: design\.file, design\.json at \/tokens\/color\/accent\/\$value\/components\/0: Is too large\..* No report prints until it is corrected\.$/,
    );
    assert.match(logo, /^branding-invalid: branding\.logo, logo\.svg: .* A cover without a logo/);
    assert.deepEqual(rest, []);
    // the folder the operator keeps the files in stands in no problem
    assert.ok(!said(settings).join("").includes(files.dir));
  });

  test("never lets a render go without a file nothing has read", () => {
    for (const layer of [{ design: { file: "/a.json" } }, { branding: { logo: "/a.svg" } }]) {
      const settings = settingsOf(settingsFromObject(layer, "the test"));
      assert.throws(() => renderOptionsOf(settings), /is not read yet/);
    }
  });
});

suite("what breaks a design", () => {
  const family = (...names: string[]) =>
    designOf({ font: { family: { body: { $type: "fontFamily", $value: names } } } });
  const translucent = { $type: "color", $value: { ...colour(1, 0, 0).$value, alpha: 0.5 } };
  for (const [what, design, message] of [
    ["no JSON", "{", /: The file is not JSON/],
    ["an empty file", "", /: The file is empty\./],
    [
      "a file over the limit",
      " ".repeat(DESIGN_FILE_BYTES + 1),
      /: It has more than 1048576 bytes/,
    ],
    ["the tokens without their document", { color: {} }, / at .*: /],
    [
      "margins without room",
      designOf({ page: { width: { $type: "dimension", $value: { value: 9, unit: "mm" } } } }),
      / at \/tokens\/page\/width: /,
    ],
    [
      "a colour no chart can draw",
      designOf({ color: { chart: { 1: translucent } } }),
      / at \/tokens\/color\/chart\/1: /,
    ],
    [
      "a font no PDF embeds",
      family("Comic Sans MS", "Inter"),
      / at \/tokens\/font\/family\/body: The list starts with the font Comic Sans MS/,
    ],
  ] as const) {
    test(what, async (t) => {
      const files = company(t);
      files.write("design", design);
      const settings = await files.load();
      assert.equal(printed(settings)[0], "design-broken");
      assert.match(said(settings)[0] ?? "", message);
    });
  }

  test("a missing file", async (t) => {
    const files = company(t);
    rmSync(files.design);
    assert.match(said(await files.load())[0] ?? "", /design\.json: The file does not exist\./);
  });
});

suite("a running server", () => {
  test("takes changes over, and an unchanged file stays the same object", async (t) => {
    const files = company(t);
    const first = await files.load();
    files.write("design", accent(0.5, 0, 0));
    const { settings } = await reloadFolders(first);
    assert.deepEqual(printed(settings), ["0.5", "10"]);
    assert.equal(settings.logo.value, first.logo.value);
  });

  test("keeps the last good state of a broken or removed file until it is corrected", async (t) => {
    const files = company(t);
    let settings = await files.load();
    files.write("design", "{");
    rmSync(files.logo);
    ({ settings } = await reloadFolders(settings));
    assert.deepEqual(printed(settings), ["1", "10"]);
    assert.deepEqual(
      operatorProblems(settings).map(({ code }) => code),
      ["design-broken", "branding-unreadable"],
    );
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
    assert.deepEqual(printed(await files.load()), ["design-broken", "branding-invalid"]);
    // what was kept passes the same checks again: one that does not is none
    for (const file of readdirSync(join(files.storage, "last-good"), { recursive: true })) {
      const path = join(files.storage, "last-good", file.toString());
      if (/design|logo/.test(path)) {
        try {
          writeFileSync(path, "{");
        } catch {
          // a folder
        }
      }
    }
    assert.deepEqual(printed(await files.load(true)), ["design-broken", "branding-invalid"]);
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
