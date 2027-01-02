// A design that starts a list of fonts with one not every document embeds (#557) breaks its template:
// which entries count, where the problem points, and that bundled families are fine.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { readTemplateFolder } from "../../../src/engine/templates/folder.ts";
import { designOf } from "../operator-design.ts";
import { templateFolder } from "./own.ts";

const family = (...names: string[]) => ({ $type: "fontFamily", $value: names });
const design = (families: object) => JSON.stringify(designOf({ font: { family: families } }));

/** The place and the font of each problem of the template `acme` with these font families. */
async function problemsOf(t: TestContext, families: object, base?: object) {
  const own = templateFolder({
    ...(base !== undefined && { base: { "design.json": design(base) } }),
    acme: {
      "design.json": design(families),
      ...(base !== undefined && { "template.json": '{"extends":"base"}' }),
    },
  });
  t.after(own.remove);
  const { broken, catalogue } = await readTemplateFolder(own.dir);
  assert.equal(Object.hasOwn(catalogue, "acme"), broken.length === 0);
  return broken.flatMap(({ problems }) =>
    problems.map(({ path, message }) => [path, /starts with the font ([^,]+),/.exec(message)?.[1]]),
  );
}

test("a list that starts with another family, a generic one included, is a problem at its token", async (t) => {
  const families = { body: family("Source Sans 3", "sans-serif"), mono: family("monospace") };
  assert.deepEqual(await problemsOf(t, families), [
    ["/tokens/font/family/body", "Source Sans 3"],
    ["/tokens/font/family/mono", "monospace"],
  ]);
});

test("a single name is one, and an alias is one at the token that has it", async (t) => {
  const families = {
    display: { $type: "fontFamily", $value: "Georgia" },
    body: { $value: "{font.family.display}" },
  };
  assert.deepEqual(await problemsOf(t, families), [
    ["/tokens/font/family/display", "Georgia"],
    ["/tokens/font/family/body", "Georgia"],
  ]);
});

test("one that an alias of the template below leads to is one at the token that names it", async (t) => {
  const base = { display: family("Inter"), body: { $value: "{font.family.display}" } };
  assert.deepEqual(await problemsOf(t, { display: family("Georgia") }, base), [
    ["/tokens/font/family/display", "Georgia"],
  ]);
});

test("Inter or JetBrains Mono first, in any case, is fine, whatever follows", async (t) => {
  const families = {
    body: family("inter", "Source Sans 3"),
    mono: family("JetBrains Mono"),
    symbols: family("Inter", "DejaVu Sans"),
  };
  assert.deepEqual(await problemsOf(t, families), []);
  assert.deepEqual(await problemsOf(t, {}), []);
});

test("DejaVu Sans first is none: a document embeds it only for a character Inter lacks", async (t) => {
  assert.deepEqual(await problemsOf(t, { body: family("DejaVu Sans", "Inter") }), [
    ["/tokens/font/family/body", "DejaVu Sans"],
  ]);
});
