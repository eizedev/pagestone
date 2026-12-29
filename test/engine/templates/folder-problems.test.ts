// A folder of templates.dir, or a template in it, that cannot be used: each problem names the
// template and its file, relative to the folder, and never a path of the machine or what a file holds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  readTemplateFolder,
  TEMPLATE_FOLDER_LIMITS,
} from "../../../src/engine/templates/folder.ts";
import { TEMPLATE_LIMITS } from "../../../src/engine/templates/limits.ts";
import { OperatorFolderError } from "../../../src/engine/util/operator-folder.ts";
import { QUARTERLY, quarterly, SECRET, templateFolder, type TemplateFiles } from "./own.ts";

/** The manifest of the example with `change` laid over it, as the text of template.json. */
const manifest = (change: Record<string, unknown>) =>
  JSON.stringify({ ...(JSON.parse(QUARTERLY["template.json"] ?? "") as object), ...change });

/** The error readTemplateFolder gives for the folder of `templates`, checked for what it shows. */
async function refusal(templates: TemplateFiles, dir?: (folder: string) => string) {
  const folder = templateFolder(templates);
  try {
    const error: unknown = await readTemplateFolder(dir?.(folder.dir) ?? folder.dir).then(
      () => assert.fail("the folder was taken"),
      (rejected: unknown) => rejected,
    );
    assert.ok(error instanceof OperatorFolderError, String(error));
    for (const shown of [error.message, error.at]) {
      assert.ok(!shown.includes(SECRET), shown);
      assert.ok(!shown.includes(folder.dir), shown);
    }
    return error;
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
  ["no manifest", { q: { "quarterly.liquid": SECRET } }, "q/template.json", /does not exist/],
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
    "no version",
    { q: quarterly({ "template.json": manifest({ version: undefined }) }) },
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
    /only \.liquid and \.css files/,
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
    return dir;
  });
  assert.deepEqual([error.at, error.message.startsWith("It is a folder")], ["q/parts", true]);
});

test("a folder that does not exist, or is a file", async () => {
  const missing = await refusal({}, (dir) => join(dir, "missing"));
  assert.deepEqual([missing.at, missing.message], ["", "The folder does not exist."]);
  const file = await refusal({ q: QUARTERLY }, (dir) => join(dir, "q", "template.json"));
  assert.deepEqual([file.at, file.message], ["", "It is not a folder."]);
});

test("more templates or files than the limits, refused before they are read", async () => {
  const many = Object.fromEntries(
    Array.from({ length: TEMPLATE_FOLDER_LIMITS.templates + 1 }, (_, i) => [`t${String(i)}`, {}]),
  );
  const templates = await refusal(many);
  assert.equal(templates.at, "");
  assert.match(templates.message, /more than 32 templates/);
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

test("a file beside the templates", async () => {
  const error = await refusal({ quarterly: QUARTERLY }, (dir) => {
    writeFileSync(join(dir, "README.md"), SECRET);
    return dir;
  });
  assert.deepEqual([error.at, /a folder of its own/.test(error.message)], ["README.md", true]);
});

test("a named pipe, which is never opened", { skip: process.platform === "win32" }, async () => {
  const error = await refusal({ q: QUARTERLY }, (dir) => {
    execFileSync("mkfifo", [join(dir, "q", "pipe.css")]);
    return dir;
  });
  assert.deepEqual([error.at, error.message], ["q/pipe.css", "It is not a regular file."]);
});
