// The operator's fonts on the REST server: a template may name one, and a file that is added,
// changed or broken while the server runs is taken over and logged.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fontFile, fontFolder, inFont } from "../engine/fonts/own.ts";
import { companyFolder, PLAIN } from "../engine/operator-design.ts";
import { templateFolder } from "../engine/templates/own.ts";
import { waitFor } from "../wait.ts";
import { FAKE_PDF, linesOf, postJson, problemOf, started } from "./helpers.ts";

/** A server with the fonts `files`, which it looks at every few milliseconds. */
async function serving(t: TestContext, ...files: string[]) {
  const folder = fontFolder(...files);
  const design = (family: string) => ({ "design.json": JSON.stringify(inFont(family)) });
  const templates = templateFolder({ boxes: design("Boxes TTF"), other: design("Corporate Sans") });
  const running = await started({
    PAGESTONE_FONTS_DIR: folder.dir,
    PAGESTONE_TEMPLATES_DIR: templates.dir,
    PAGESTONE_FOLDERS_RELOAD_MS: "20",
  });
  t.after(async () => {
    await running.server.close();
    folder.remove();
    templates.remove();
  });
  let html = "";
  running.engine.print = (document) => {
    html = document;
    return Promise.resolve(FAKE_PDF);
  };
  return {
    ...folder,
    /** How often a document in `template` carries the boxes' font, or the code of the refusal. */
    print: async (template: string) => {
      const response = await postJson(running.server, "/v1/render", { ...PLAIN, template });
      if (response.status !== 200) return (await problemOf(response))[1];
      assert.equal(response.headers.get("report-warnings"), null);
      return html.split('font-family: "Boxes TTF"').length - 1;
    },
    logged: (event: string, text: string) =>
      waitFor(`${event}: ${text}`, () =>
        linesOf(running).find((line) => line.event === event && String(line.msg).includes(text)),
      ),
  };
}

test("a template names an operator's font, and one without a file is refused until it is there", async (t) => {
  const { print, write, logged } = await serving(t, "boxes-bold.ttf");
  const reason =
    "other/design.json at /tokens/font/family/body: The list starts with the font Corporate Sans, which no PDF embeds: no usable file in fonts.dir has this family. Add one, or start the list with Inter, JetBrains Mono or Boxes TTF.";
  await logged("template_broken", reason);
  assert.equal(await print("other"), "template-broken");
  assert.equal(await print("boxes"), 1);
  write("boxes-regular.ttf", fontFile("boxes-regular.ttf"));
  await logged("folders_changed", "added fonts/boxes-regular.ttf");
  assert.equal(await print("boxes"), 2);
  assert.equal(await print("other"), "template-broken");
});

test("a font that goes while the server runs still prints while a template needs it", async (t) => {
  const { print, write, logged, dir } = await serving(t, "boxes-regular.ttf", "boxes-bold.ttf");
  // a folder that is suddenly empty would stay whole as it was
  write("boxes-regular.otf", fontFile("boxes-regular.otf"));
  await logged("folders_changed", "added fonts/boxes-regular.otf");
  for (const file of ["boxes-regular.ttf", "boxes-bold.ttf"]) rmSync(join(dir, file));
  await logged("template_broken", "The list starts with the font Boxes TTF");
  await logged("font_broken", "boxes-regular.ttf: The file is gone.");
  assert.equal(await print("boxes"), 2);
});

test("a font added, broken and corrected counts without a restart", async (t) => {
  const { print, write, logged } = await serving(t, "boxes-regular.ttf");
  await logged("font_note", "Boxes TTF has no bold file");
  assert.equal(await print("boxes"), 1);
  write("boxes-bold.ttf", fontFile("boxes-bold.ttf"));
  await logged("folders_changed", "added fonts/boxes-bold.ttf");
  assert.equal(await print("boxes"), 2);
  write("boxes-bold.ttf", "no font");
  await logged("font_broken", "boxes-bold.ttf: It is no TTF");
  assert.equal(await print("boxes"), 2);
  write("boxes-bold.ttf", fontFile("boxes-bold.ttf"));
  await logged("folders_changed", "corrected fonts/boxes-bold.ttf");
});

for (const keeps of [true, false]) {
  const title = keeps ? "prints what was kept" : "refuses the template that names one";
  test(`a server whose folder of fonts is missing starts, ${title}, and takes it over`, async (t) => {
    const [folder, storage] = [fontFolder("boxes-regular.ttf"), fontFolder()];
    const company = companyFolder(inFont("Boxes TTF"));
    const env = {
      PAGESTONE_FONTS_DIR: folder.dir,
      ...company.env,
      PAGESTONE_FOLDERS_RELOAD_MS: "20",
      ...(keeps && { PAGESTONE_STORAGE_DIR: storage.dir }),
    };
    await (await started(env)).server.close();
    folder.remove();
    const running = await started(env);
    t.after(async () => {
      await running.server.close();
      for (const { remove } of [folder, storage, company]) remove();
    });
    const logged = (event: string) => linesOf(running).filter((line) => line.event === event);
    const status = async () => (await postJson(running.server, "/v1/render", PLAIN)).status;
    const reason = "fonts.dir: The folder does not exist.";
    assert.deepEqual(
      logged("font_broken").map(({ msg }) => msg),
      [keeps ? `${reason} Its last good state still prints.` : reason],
    );
    assert.equal(await status(), keeps ? 200 : 422);
    mkdirSync(folder.dir);
    folder.write("boxes-regular.ttf", fontFile("boxes-regular.ttf"));
    const taken = await waitFor("the folder is taken over", () => logged("folders_changed")[0]);
    const change = keeps
      ? "corrected fonts/boxes-regular.ttf"
      : "added templates/company, fonts/boxes-regular.ttf";
    assert.equal(taken.msg, `Taken over: ${change}.`);
    assert.equal(await status(), 200);
    assert.deepEqual(logged("folder_untouched"), []);
  });
}
