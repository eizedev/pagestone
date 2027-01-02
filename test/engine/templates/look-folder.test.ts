// What is found in a template's folder besides what does not work at all: links that lead out of a folder
// named by its path, names of tokens nothing knows, and the first of very many unknown pictures.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { designFindings } from "../../../src/engine/templates/findings.ts";
import { readTemplateFolder, withTemplateFolder } from "../../../src/engine/templates/folder.ts";
import { colour, designOf, logoOf } from "../operator-design.ts";
import { manifest, offered } from "./look-helpers.ts";

test("a folder by its path is read alone: no link of it or its base leads out of it", async (t) => {
  const { dir, catalogue, broken } = await offered(t, {
    company: { "logo.svg": logoOf(1) },
    customer: { "template.json": manifest({ extends: "company" }) },
    other: { "logo.svg": logoOf(9) },
  });
  const beside = { catalogue: {}, broken };
  const named = async () => (await withTemplateFolder(join(dir, "customer"), beside)).broken;
  const link = (folder: string, to: string) => {
    rmSync(join(dir, folder, "stamp.svg"), { force: true });
    symlinkSync(join(dir, to), join(dir, folder, "stamp.svg"));
  };
  // a link to another place in the folder itself stays right
  mkdirSync(join(dir, "customer/.data"));
  writeFileSync(join(dir, "customer/.data/stamp.svg"), logoOf(2));
  link("customer", "customer/.data/stamp.svg");
  assert.deepEqual(await named(), []);
  for (const folder of ["customer", "company"]) {
    link(folder, "other/logo.svg");
    const [problem] = (await named())[0]?.problems ?? [];
    assert.match(problem?.message ?? "", /link that leads out of the template's folder/, folder);
    // in templates.dir, all folders are the operator's
    assert.deepEqual((await readTemplateFolder(dir)).broken, []);
  }
  assert.ok(Object.hasOwn(catalogue, "other"));
});

test("a base beside a folder named by its path is no link", async (t) => {
  const { dir } = await offered(t, {
    customer: { "template.json": manifest({ extends: "company" }) },
    other: { "logo.svg": logoOf(9) },
  });
  const named = async (catalogue = {}) =>
    withTemplateFolder(join(dir, "customer"), { catalogue, broken: [] });
  symlinkSync(join(dir, "other"), join(dir, "company"));
  // it does not pass to a template of the same name on offer either
  const { company } = (await readTemplateFolder(dir)).catalogue;
  assert.ok(company !== undefined);
  for (const catalogue of [{}, { company }]) {
    const read = await named(catalogue);
    assert.ok(!Object.hasOwn(read.catalogue, "customer"));
    const messages = read.broken.flatMap(({ problems }) => problems.map(({ message }) => message));
    assert.ok(
      messages.some((text) => /extends company, which is broken, .*It is a link/.test(text)),
      messages.join("\n"),
    );
  }
  rmSync(join(dir, "company"));
  assert.ok(Object.hasOwn((await named({ company })).catalogue, "customer"));
});

test("a problem in the Liquid of a stylesheet or a partial names that file", async (t) => {
  const wrong = "h1 { margin: 0 }\nh2::after { content: '{{ title | css_escape }}' }";
  const layout = "<!doctype html>{% include part.liquid %}";
  const { broken } = await offered(t, {
    base: { "layout.css": "h3 { margin: 0 }" },
    css: { "template.json": manifest({ extends: "base" }), "layout.css": wrong },
    part: { "layout.liquid": layout, "part.liquid": wrong },
  });
  const lines = broken.flatMap(({ file, problems }) =>
    problems.map(({ message }) => `${file} ${/\(.*line.*\)/.exec(message)?.[0] ?? message}`),
  );
  assert.deepEqual(lines, [
    "css/layout.css (css/layout.css, line 2, column 26)",
    "part/part.liquid (part.liquid, line 2, column 26)",
  ]);
});

test("the pictures a template places count against the limit of the document", async (t) => {
  const picture = logoOf(5).replace("<rect", `<g>${" ".repeat(20_000)}</g><rect`);
  const places = (times: number) => `a { background: url("stamp.svg") }\n`.repeat(times);
  const { print } = await offered(t, {
    one: { "stamp.svg": picture, "layout.css": places(1) },
    many: { "stamp.svg": picture, "layout.css": places(20) },
  });
  const outputBytes = Buffer.byteLength(await print("one")) + 50_000;
  await print("one", undefined, { limits: { outputBytes } });
  await assert.rejects(print("many", undefined, { limits: { outputBytes } }), {
    code: "template-output",
  });
});

test("names of tokens that nothing knows are found, each where it stands", async (t) => {
  const brand = { brand: { blue: colour(0, 0, 1), red: colour(1, 0, 0), old: colour(1, 1, 0) } };
  const alias = { $value: "{brand.blue}" };
  const { catalogue } = await offered(t, {
    under: { "design.json": JSON.stringify(designOf({ house: { green: colour(0, 1, 0) } })) },
    company: {
      "design.json": JSON.stringify(
        designOf({
          ...brand,
          color: { acccent: colour(1, 0, 0), accent: alias, chart: { 9: alias } },
        }),
      ),
      "layout.css": [
        "/* var(--ps-none) */",
        "h1 { --ps-own: 1; margin: var(--ps-own) var(--ps-space-4); color: var(--ps-brand-red) }",
        "h2 { color: var(--ps-house-green); margin: var(--ps-space-44) var(--ps-gap, 0) }",
      ].join("\n"),
    },
  });
  const { company, under } = catalogue;
  assert.ok(company !== undefined && under !== undefined);
  const shown = (look = under.look) =>
    designFindings(company, look).warnings.map(({ code, file, path = "", message }) =>
      [code, file, path, message].join(" "),
    );
  const unused = "design-token-unknown company/design.json /tokens/";
  const known = [
    `${unused}brand/old brand.old changes nothing: no default token has this name, and nothing uses it.`,
    `${unused}color/acccent color.acccent changes nothing: no default token has this name, and nothing uses it. Did you mean color.accent?`,
    "design-token-unknown company/layout.css  Line 3 reads --ps-space-44, and no design has a token for it.",
  ];
  assert.deepEqual(shown(), known);
  assert.equal(shown({}).length, known.length + 1);
  for (const template of Object.values(catalogue).filter(({ source }) => source === undefined))
    assert.deepEqual(designFindings(template).warnings, [], template.name);
});

test("a stylesheet with very many unknown pictures names the first of them", async (t) => {
  const css = `a { background: url("none.svg") }\n`.repeat(8000);
  const { broken, print } = await offered(t, { company: { "layout.css": css } });
  const lines = broken[0]?.problems.map(({ message }) => /^Line (\d+)/.exec(message)?.[1]);
  assert.deepEqual(
    lines,
    Array.from({ length: 20 }, (_, i) => String(i + 1)),
  );
  assert.equal(broken[0]?.more, true);
  await assert.rejects(print("company"), { message: /It has at least 17 more\./ });
  // as many as are named, and no more
  const few = css.slice(0, css.indexOf("\n") + 1).repeat(20);
  const [entry] = (await offered(t, { company: { "layout.css": few } })).broken;
  assert.deepEqual([entry?.problems.length, entry?.more], [20, undefined]);
});
