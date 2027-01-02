// A template of templates.dir that cannot be used: each problem names the
// template and its file, relative to the folder, and never a path of the machine or what a file holds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { builtinTemplates } from "../../../src/engine/templates/builtin.ts";
import {
  readTemplateFolder,
  TEMPLATE_FOLDER_LIMITS,
} from "../../../src/engine/templates/folder.ts";
import { TEMPLATE_LIMITS } from "../../../src/engine/templates/limits.ts";
import { QUARTERLY, quarterly, SECRET, templateFolder, type TemplateFiles } from "./own.ts";

/** The manifest of the example with `change` laid over it, as the text of template.json. */
const manifest = (change: Record<string, unknown>) =>
  JSON.stringify({ ...(JSON.parse(QUARTERLY["template.json"] ?? "") as object), ...change });

/** Checks that a problem shows neither what a file holds nor a path of the machine. */
function shownSafely(shown: readonly string[], dir: string) {
  for (const text of shown) {
    assert.ok(!text.includes(SECRET), text);
    assert.ok(!text.includes(dir), text);
  }
}

/** The one broken template of the folder of `templates`, its built-in ones all there. */
async function refusal(templates: TemplateFiles, change?: (folder: string) => void) {
  const folder = templateFolder(templates);
  try {
    change?.(folder.dir);
    const { catalogue, broken } = await readTemplateFolder(folder.dir);
    assert.deepEqual(catalogue, builtinTemplates());
    const [entry, ...more] = broken;
    assert.ok(entry !== undefined && more.length === 0, JSON.stringify(broken));
    const message = entry.problems.map((problem) => problem.message).join();
    shownSafely([entry.file, message], folder.dir);
    return { at: entry.file, message };
  } finally {
    folder.remove();
  }
}

/** What a folder holds that cannot be used: the template or file the problem names, and its message. */
const CASES: [string, TemplateFiles, string, RegExp][] = [
  ["a built-in template's name", { report: QUARTERLY }, "report", /A built-in template/],
  ["a name with capitals", { Quarterly: QUARTERLY }, "Quarterly", /name starts with/],
  [
    "a stylesheet as the entry",
    { q: quarterly({ "template.json": manifest({ entry: "quarterly.css" }) }) },
    "q/template.json",
    /entry is a \.liquid file/,
  ],
  [
    "a stylesheet named in capitals",
    { q: quarterly({ "Print.CSS": "" }) },
    "q/Print.CSS",
    /file name starts with/,
  ],
  [
    "a prototype key in the fields",
    {
      q: quarterly({
        "template.json": manifest({ fields: JSON.parse('{"__proto__":"required"}') as object }),
      }),
    },
    "q/template.json",
    /fields are some of/,
  ],
  [
    "files together over the worker's source",
    {
      q: quarterly({
        "a.css": "a".repeat(TEMPLATE_LIMITS.parseChars / 2),
        "b.css": "b".repeat(TEMPLATE_LIMITS.parseChars / 2),
      }),
    },
    // the two halves fill the limit, so the next file in order goes over it
    "q/quarterly.css",
    /more than 1000000 bytes together/,
  ],
  [
    "Liquid that does not parse",
    { q: quarterly({ "quarterly.liquid": "{% for %}" }) },
    "q/quarterly.liquid",
    /trial render failed: The template is no valid Liquid/,
  ],
  [
    "an optional title printed without an if, named",
    { q: quarterly({ "quarterly.liquid": "x\n{{ title }}" }) },
    "q/quarterly.liquid",
    /^A trial render failed: The template uses the optional field title outside an \{% if %\}, and a report may leave it out\. \(quarterly\.liquid, line 2, column 4\)$/,
  ],
  [
    "a field its contract does not name, named",
    {
      q: quarterly({
        "template.json": manifest({ fields: { sections: "required", stylesheet: "required" } }),
        "quarterly.liquid": "{{ lang | upcase }}",
      }),
    },
    "q/quarterly.liquid",
    /trial render failed: The template uses the field lang, which its contract does not name/,
  ],
  [
    "a section's title printed without an if",
    { q: quarterly({ "quarterly.liquid": "{% for s in sections %}{{ s.title }}{% endfor %}" }) },
    "q/quarterly.liquid",
    /trial render failed: The template failed while rendering/,
  ],
  [
    "a section's first block printed without an if",
    {
      q: quarterly({ "quarterly.liquid": "{% for s in sections %}{{ s.blocks[0] }}{% endfor %}" }),
    },
    "q/quarterly.liquid",
    /trial render failed: The template failed while rendering/,
  ],
  [
    "a variable that does not exist",
    { q: quarterly({ "quarterly.liquid": "{{ nothere }}" }) },
    "q/quarterly.liquid",
    /trial render failed: The template failed while rendering/,
  ],
  [
    "a partial that does not exist",
    { q: quarterly({ "quarterly.liquid": "{% include nothere %}" }) },
    "q/quarterly.liquid",
    /trial render failed/,
  ],
  [
    "a layout without its manifest",
    { q: { "quarterly.liquid": SECRET } },
    "q/quarterly.liquid",
    /Nothing uses it: without layout\.liquid, or an entry in template\.json/,
  ],
  [
    "a manifest that is no JSON",
    { q: quarterly({ "template.json": SECRET }) },
    "q/template.json",
    /not valid JSON/,
  ],
  [
    "a manifest that is a list",
    { q: quarterly({ "template.json": "[]" }) },
    "q/template.json",
    /not a JSON object/,
  ],
  [
    "a description of more than one line of a page",
    { q: quarterly({ "template.json": manifest({ description: "x".repeat(201) }) }) },
    "q/template.json",
    /Its description has more than 200 characters/,
  ],
  [
    "a footer's text of more than one line of a page",
    { q: quarterly({ "template.json": manifest({ footer: { text: "x".repeat(201) } }) }) },
    "q/template.json",
    /Its footer has a text that has more than 200 characters/,
  ],
  [
    "a footer's logo at the left",
    { q: quarterly({ "template.json": manifest({ footer: { logo: "left" } }) }) },
    "q/template.json",
    /Its footer has a logo that is not true or false/,
  ],
  [
    "a header's logo at a side there is none",
    { q: quarterly({ "template.json": manifest({ header: { logo: "right" } }) }) },
    "q/template.json",
    /Its header has a logo that is not true, false or "left"/,
  ],
  [
    "a name in the manifest",
    { q: quarterly({ "template.json": manifest({ name: "x" }) }) },
    "q/template.json",
    /"name" is no field/,
  ],
  [
    "a prototype key in the manifest",
    { q: quarterly({ "template.json": `{"__proto__":"${SECRET}",${manifest({}).slice(1)}` }) },
    "q/template.json",
    /"__proto__" is no field/,
  ],
  [
    "a version of two parts",
    { q: quarterly({ "template.json": manifest({ version: "1.0" }) }) },
    "q/template.json",
    /Its version is major\.minor\.patch/,
  ],
  [
    "a version in a list",
    { q: quarterly({ "template.json": manifest({ version: ["1.0.0"] }) }) },
    "q/template.json",
    /Its version/,
  ],
  [
    "an entry that is no file",
    { q: quarterly({ "template.json": manifest({ entry: "main.liquid" }) }) },
    "q/template.json",
    /entry is not one of its files/,
  ],
  [
    "an unknown field",
    { q: quarterly({ "template.json": manifest({ fields: { logo: "optional" } }) }) },
    "q/template.json",
    /fields are some of/,
  ],
  [
    "an unknown page",
    { q: quarterly({ "template.json": manifest({ page: "sideways" }) }) },
    "q/template.json",
    /portrait or landscape/,
  ],
  [
    "sections it says it turns, and does not",
    { q: quarterly({ "template.json": manifest({ page: "portrait", turnsSections: true }) }) },
    "q/quarterly.liquid",
    /does not give a section with an orientation the class ps-section-landscape/,
  ],
  [
    "sections it turns one way only",
    {
      q: quarterly({
        "template.json": manifest({ page: "portrait", turnsSections: true }),
        "quarterly.liquid": `${QUARTERLY["quarterly.liquid"] ?? ""}<p class="ps-section-landscape"></p>`,
      }),
    },
    "q/quarterly.liquid",
    /the class ps-section-portrait, in quotes/,
  ],
  [
    "sections it turns only in its CSS",
    {
      q: quarterly({
        "template.json": manifest({ page: "portrait", turnsSections: true }),
        "quarterly.css": `${QUARTERLY["quarterly.css"] ?? ""}\n.ps-section-landscape h2 { margin: 0; }`,
      }),
    },
    "q/quarterly.liquid",
    /does not give a section with an orientation the class ps-section-landscape/,
  ],
  [
    "a block limit of 0",
    { q: quarterly({ "template.json": manifest({ blockLimits: { pivotValueColumns: 0 } }) }) },
    "q/template.json",
    /block limits/,
  ],
  [
    "a file of another kind",
    { q: quarterly({ "notes.md": SECRET }) },
    "q/notes.md",
    /only template\.json, design\.json, \.liquid and \.css files and pictures/,
  ],
  [
    "a file name with capitals",
    { q: quarterly({ "Main.liquid": SECRET }) },
    "q/Main.liquid",
    /file name starts with/,
  ],
  [
    "a file that is no UTF-8",
    { q: quarterly({ "quarterly.css": Buffer.from([0xff, 0xfe, 0x00]) }) },
    "q/quarterly.css",
    /not UTF-8/,
  ],
  [
    "a manifest over its limit",
    { q: quarterly({ "template.json": " ".repeat(64 * 1024 + 1) }) },
    "q/template.json",
    /more than 65536 bytes/,
  ],
  [
    "files over the worker's source",
    { q: quarterly({ "quarterly.css": "a".repeat(TEMPLATE_LIMITS.parseChars + 1) }) },
    "q/quarterly.css",
    /more than 1000000 bytes together/,
  ],
];
for (const [what, templates, at, message] of CASES) {
  test(`refused: ${what}`, async () => {
    const error = await refusal(templates);
    assert.equal(error.at, at);
    assert.match(error.message, message);
  });
}

test("a folder in a template", async () => {
  const error = await refusal({ q: QUARTERLY }, (dir) => {
    mkdirSync(join(dir, "q", "parts"));
  });
  assert.deepEqual([error.at, error.message.startsWith("It is a folder")], ["q/parts", true]);
});

test("more files than a template may hold", async () => {
  const files = Object.fromEntries(
    Array.from({ length: TEMPLATE_FOLDER_LIMITS.files }, (_, i) => [`p${String(i)}.liquid`, ""]),
  );
  const tooMany = await refusal({ q: quarterly(files) });
  assert.deepEqual([tooMany.at, /more than 32 files/.test(tooMany.message)], ["q", true]);
});

test("a name with control characters is shown without them", async () => {
  const error = await refusal({ "q\u001b[31m": QUARTERLY });
  assert.equal(error.at, "q[31m");
});

test("a named pipe, which is never opened", { skip: process.platform === "win32" }, async () => {
  const error = await refusal({ q: QUARTERLY }, (dir) => {
    execFileSync("mkfifo", [join(dir, "q", "pipe.css")]);
  });
  assert.deepEqual([error.at, error.message], ["q/pipe.css", "It is not a regular file."]);
});
