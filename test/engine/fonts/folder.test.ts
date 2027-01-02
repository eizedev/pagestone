// The folder of the operator's fonts (folder.ts): what counts as a font in it, its limits, two files
// of one face, and the state before of a file that broke.
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { suite, test, type TestContext } from "node:test";
import { FONT_FOLDER_LIMITS, readFontFolder } from "../../../src/engine/fonts/folder.ts";
import { fontFile, fontFolder } from "./own.ts";

/** A folder with `files`, removed after the test. */
function folder(t: TestContext, ...files: string[]) {
  const made = fontFolder(...files);
  t.after(made.remove);
  return made;
}

/** What is wrong with a folder's files, each with its name. */
const problems = ({ broken }: Awaited<ReturnType<typeof readFontFolder>>) =>
  broken.map(({ file, problems: [first] }) => `${file}: ${first?.message ?? ""}`);

/** A font file of `bytes` bytes: what follows the tables of a font is not read. */
const sized = (file: string, bytes: number) =>
  Buffer.concat([fontFile(file), Buffer.alloc(bytes - fontFile(file).length)]);

suite("the folder of the operator's fonts", () => {
  test("is none without the setting", async () => {
    assert.deepEqual(await readFontFolder(""), { files: {}, broken: [] });
  });

  test("holds fonts by what they say they are, and leaves other files alone", async (t) => {
    const own = folder(t, "boxes-bold.woff2");
    own.write("any name.TTF", fontFile("boxes-regular.ttf"));
    own.write("LICENCE.txt", "The licence");
    own.write(".hidden.ttf", "no font");
    mkdirSync(join(own.dir, "older"));
    const read = await readFontFolder(own.dir);
    assert.deepEqual(problems(read), []);
    assert.deepEqual(
      Object.entries(read.files).map(([name, { family, weight }]) => [name, family, weight]),
      [
        ["any name.TTF", "Boxes TTF", 400],
        ["boxes-bold.woff2", "Boxes WOFF2", 700],
      ],
    );
  });

  test("names each file that cannot be used, and prints in the others", async (t) => {
    const own = folder(t, "boxes-regular.ttf", "boxes-variable.ttf");
    own.write("copy.ttf", fontFile("boxes-regular.ttf"));
    own.write("fonts.ttc", "ttcf");
    symlinkSync("/etc/hosts", join(own.dir, "out.ttf"));
    const read = await readFontFolder(own.dir);
    assert.deepEqual(Object.keys(read.files), ["boxes-regular.ttf"]);
    const [variable, copy, collection, out, ...rest] = problems(read);
    assert.match(variable ?? "", /^boxes-variable\.ttf: It is a variable font/);
    assert.match(copy ?? "", /^copy\.ttf: .*same family, weight and style as boxes-regular\.ttf/);
    assert.match(collection ?? "", /^fonts\.ttc: It is a collection/);
    assert.match(out ?? "", /^out\.ttf: It is a link that leads out of fonts\.dir/);
    assert.deepEqual(rest, []);
  });

  test("keeps the state before of a file that broke, and the object of one that did not change", async (t) => {
    const own = folder(t, "boxes-regular.ttf", "boxes-bold.ttf");
    const before = await readFontFolder(own.dir);
    own.write("boxes-regular.ttf", fontFile("boxes-regular.ttf").subarray(0, 900));
    const after = await readFontFolder(own.dir, before.files);
    assert.deepEqual(problems(after), [
      "boxes-regular.ttf: The font file is damaged or incomplete.",
    ]);
    for (const name of ["boxes-regular.ttf", "boxes-bold.ttf"]) {
      assert.ok(after.files[name]);
      assert.equal(after.files[name], before.files[name]);
    }
  });
});

suite("the limits of the folder", () => {
  const { files, fileBytes, folderBytes } = FONT_FOLDER_LIMITS;

  test("a file over its bytes is not read", async (t) => {
    const own = folder(t);
    own.write("large.ttf", sized("boxes-regular.ttf", fileBytes + 1));
    own.write("most.ttf", sized("boxes-bold.ttf", fileBytes));
    const read = await readFontFolder(own.dir);
    assert.deepEqual(problems(read), [`large.ttf: It has more than ${String(fileBytes)} bytes.`]);
    assert.deepEqual(Object.keys(read.files), ["most.ttf"]);
  });

  test("all files together have a limit, and a new one pushes none out that printed", async (t) => {
    const own = folder(t);
    const fits = folderBytes / fileBytes;
    const names = ["regular.ttf", "bold.ttf", "regular.otf", "bold.otf"].slice(0, fits);
    for (const name of names) own.write(name, sized(`boxes-${name}`, fileBytes));
    const before = await readFontFolder(own.dir);
    assert.deepEqual(problems(before), []);
    own.write("a-new.woff2", fontFile("boxes-regular.woff2"));
    const after = await readFontFolder(own.dir, before.files);
    assert.deepEqual(Object.keys(after.files), names.toSorted());
    assert.deepEqual(problems(after), [
      `a-new.woff2: The fonts of the folder have more than ${String(folderBytes)} bytes together.`,
    ]);
  });

  test("more files than it may hold are not loaded", async (t) => {
    const own = folder(t);
    for (let i = 0; i <= files; i++) own.write(`${String(i).padStart(3, "0")}.ttf`, "no font");
    const read = await readFontFolder(own.dir);
    assert.equal(read.broken.length, files + 1);
    assert.equal(read.broken.at(-1)?.most, files);
  });
});
