// The operator's fonts on the REST server: a report's design may name one, and a file that is added,
// changed or broken while the server runs is taken over and logged.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { fontFile, fontFolder, inFont } from "../engine/fonts/own.ts";
import { companyFolder, PLAIN } from "../engine/operator-design.ts";
import { waitFor } from "../wait.ts";
import { FAKE_PDF, linesOf, postJson, started } from "./helpers.ts";

/** A server with the fonts `files`, which it looks at every few milliseconds. */
async function serving(t: TestContext, ...files: string[]) {
  const folder = fontFolder(...files);
  const running = await started({
    PAGESTONE_FONTS_DIR: folder.dir,
    PAGESTONE_FOLDERS_RELOAD_MS: "20",
  });
  t.after(async () => {
    await running.server.close();
    folder.remove();
  });
  let html = "";
  running.engine.print = (document) => {
    html = document;
    return Promise.resolve(FAKE_PDF);
  };
  return {
    ...folder,
    /** How often the printed document carries the font `family`, and the answer's warnings. */
    print: async (family: string) => {
      const request = { ...PLAIN, tokens: inFont(family) };
      const response = await postJson(running.server, "/v1/render", request);
      assert.equal(response.status, 200);
      const faces = html.split(`font-family: "${family}"`).length - 1;
      return [faces, response.headers.get("report-warnings")];
    },
    logged: (event: string, text: string) =>
      waitFor(`${event}: ${text}`, () =>
        linesOf(running).find((line) => line.event === event && String(line.msg).includes(text)),
      ),
  };
}

test("a report's design names an operator's font, and a font without a file warns", async (t) => {
  const { print } = await serving(t, "boxes-regular.ttf", "boxes-bold.ttf");
  assert.deepEqual(await print("Boxes TTF"), [2, null]);
  const [faces, warnings] = await print("Corporate Sans");
  assert.equal(faces, 0);
  assert.match(String(warnings), /^text-font-unavailable;/);
});

test("a font added, broken and corrected counts without a restart", async (t) => {
  const { print, write, logged } = await serving(t, "boxes-regular.ttf");
  await logged("font_note", "Boxes TTF has no bold file");
  assert.equal((await print("Boxes TTF"))[0], 1);
  write("boxes-bold.ttf", fontFile("boxes-bold.ttf"));
  await logged("folders_changed", "added fonts/boxes-bold.ttf");
  assert.equal((await print("Boxes TTF"))[0], 2);
  write("boxes-bold.ttf", "no font");
  await logged("font_broken", "boxes-bold.ttf: It is no TTF");
  assert.equal((await print("Boxes TTF"))[0], 2);
  write("boxes-bold.ttf", fontFile("boxes-bold.ttf"));
  await logged("folders_changed", "corrected fonts/boxes-bold.ttf");
});

for (const keeps of [true, false]) {
  const title = keeps ? "prints what was kept" : "refuses only what needs it";
  test(`a server whose folder of fonts is missing starts, ${title}, and takes it over`, async (t) => {
    const [folder, storage] = [fontFolder("boxes-regular.ttf"), fontFolder()];
    const company = companyFolder(inFont("Boxes TTF"));
    const plain = companyFolder(inFont("Inter"));
    const env = {
      PAGESTONE_FONTS_DIR: folder.dir,
      PAGESTONE_DESIGN_FILE: company.design,
      PAGESTONE_FOLDERS_RELOAD_MS: "20",
      ...(keeps && { PAGESTONE_STORAGE_DIR: storage.dir }),
    };
    await (await started(env)).server.close();
    folder.remove();
    const running = await started(env);
    t.after(async () => {
      await running.server.close();
      for (const { remove } of [folder, storage, company, plain]) remove();
    });
    const logged = (event: string) => linesOf(running).filter((line) => line.event === event);
    const status = async ({ server } = running) =>
      (await postJson(server, "/v1/render", PLAIN)).status;
    const reason = "fonts.dir: The folder does not exist.";
    assert.deepEqual(
      logged("font_broken").map(({ msg }) => msg),
      [keeps ? `${reason} Its last good state still prints.` : reason],
    );
    assert.equal(await status(), keeps ? 200 : 422);
    // a design that needs no font of the folder prints
    const other = await started({ ...env, PAGESTONE_DESIGN_FILE: plain.design });
    assert.equal(await status(other), 200);
    await other.server.close();
    mkdirSync(folder.dir);
    folder.write("boxes-regular.ttf", fontFile("boxes-regular.ttf"));
    const taken = await waitFor("the folder is taken over", () => logged("folders_changed")[0]);
    const change = keeps ? "corrected" : "added";
    assert.match(String(taken.msg), new RegExp(`${change} fonts/boxes-regular\\.ttf`));
    assert.equal(await status(), 200);
    assert.deepEqual(logged("folder_untouched"), []);
  });
}
