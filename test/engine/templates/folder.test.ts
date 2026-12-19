// The operator's own templates from templates.dir: each folder one template beside the built-in
// ones, read within limits and checked as createCatalogue checks a template, and every problem
// naming the template and its file, never a path of the machine or what a file holds.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { Report } from "../../../src/engine/schema/types.ts";
import { builtinTemplates } from "../../../src/engine/templates/builtin.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";
import {
  readTemplateFolder,
  TEMPLATE_FOLDER_LIMITS,
  TemplateFolderError,
} from "../../../src/engine/templates/folder.ts";
import { TEMPLATE_LIMITS } from "../../../src/engine/templates/limits.ts";
import { QUARTERLY, templateFolder, type TemplateFiles } from "./own.ts";

const CONTEXT = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
const REPORT: Report = {
  schemaVersion: 1,
  title: "Q3",
  sections: [{ title: "Overview", blocks: [{ type: "text", format: "markdown", content: "Hi" }] }],
};

/** What a file holds, which no problem may show. */
const SECRET = "SECRET-CONTENT-7f3a";

/** The manifest of the example with `change` laid over it, as the text of template.json. */
const manifest = (change: Record<string, unknown>) =>
  JSON.stringify({ ...(JSON.parse(QUARTERLY["template.json"] ?? "") as object), ...change });

/** The example template with `change` laid over its files. */
const quarterly = (change: Record<string, string | Buffer> = {}) => ({ ...QUARTERLY, ...change });

/** The error readTemplateFolder gives for the folder of `templates`, checked for what it shows. */
async function refusal(templates: TemplateFiles, dir?: (folder: string) => string) {
  const folder = templateFolder(templates);
  try {
    const error: unknown = await readTemplateFolder(dir?.(folder.dir) ?? folder.dir).then(
      () => assert.fail("the folder was taken"),
      (rejected: unknown) => rejected,
    );
    assert.ok(error instanceof TemplateFolderError, String(error));
    for (const shown of [error.message, error.at]) {
      assert.ok(!shown.includes(SECRET), shown);
      assert.ok(!shown.includes(folder.dir), shown);
    }
    return error;
  } finally {
    folder.remove();
  }
}

test("the example of the templates page renders as written, beside the built-in templates", async () => {
  const folder = templateFolder({ quarterly: QUARTERLY });
  try {
    const catalogue = await readTemplateFolder(folder.dir);
    const names = [...Object.keys(builtinTemplates()), "quarterly"].sort();
    assert.deepEqual(Object.keys(catalogue).sort(), names);
    assert.equal(catalogue.quarterly?.version, "1.0.0");
    const html = await renderDocument({ report: REPORT, template: "quarterly" }, CONTEXT, {
      catalogue,
    });
    assert.match(html, /<html lang="en-GB">/);
    assert.match(html, /<h1>Q3<\/h1>/);
    assert.match(html, /<h2>Overview<\/h2>/);
    assert.match(html, /font-size: var\(--ps-font-size-h1\)/);
  } finally {
    folder.remove();
  }
});

test("without a folder, the built-in templates", async () => {
  assert.equal(await readTemplateFolder(""), builtinTemplates());
});

test("a name that starts with a dot is skipped, in the folder and in a template", async () => {
  const folder = templateFolder({ quarterly: quarterly({ ".quarterly.liquid.swp": SECRET }) });
  try {
    writeFileSync(join(folder.dir, ".DS_Store"), SECRET);
    mkdirSync(join(folder.dir, "..data"));
    const catalogue = await readTemplateFolder(folder.dir);
    assert.deepEqual(Object.keys(catalogue.quarterly?.files ?? {}).sort(), [
      "quarterly.css",
      "quarterly.liquid",
    ]);
  } finally {
    folder.remove();
  }
});

test("a link may lead to a file in the folder, never out of it", async () => {
  const outside = templateFolder({ elsewhere: { "page.css": SECRET } });
  const folder = templateFolder({ quarterly: QUARTERLY, second: QUARTERLY });
  try {
    const second = join(folder.dir, "second");
    writeFileSync(join(second, "quarterly.css"), "");
    // a stylesheet two templates share
    const shared = join(folder.dir, "quarterly", "quarterly.css");
    symlinkSync(shared, join(second, "shared.css"));
    const catalogue = await readTemplateFolder(folder.dir);
    assert.equal(catalogue.second?.files["shared.css"], QUARTERLY["quarterly.css"]);
    symlinkSync(join(outside.dir, "elsewhere", "page.css"), join(second, "page.css"));
    const error = await readTemplateFolder(folder.dir).catch((e: unknown) => e);
    assert.ok(error instanceof TemplateFolderError);
    assert.equal(error.at, "second/page.css");
    assert.match(error.message, /leads out of templates\.dir/);
    assert.ok(!error.message.includes(outside.dir));
  } finally {
    folder.remove();
    outside.remove();
  }
});

test("the folder's limits are those the templates page states", () => {
  assert.equal(TEMPLATE_FOLDER_LIMITS.templateBytes, TEMPLATE_LIMITS.parseChars);
  const page = readFileSync(
    new URL("../../../docs/concepts/templates.md", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  const { templates, files, manifestBytes, templateBytes } = TEMPLATE_FOLDER_LIMITS;
  assert.ok(page.includes(`at most ${String(templates)} templates`));
  assert.ok(page.includes(`a template at most ${String(files)} files`));
  assert.ok(page.includes(`at most ${String(manifestBytes / 1024)} KiB`));
  assert.ok(page.includes(`at most ${templateBytes.toLocaleString("en-US")} bytes together`));
});

/** What a folder holds that cannot be used: the template or file the problem names, and its message. */
const CASES: [string, TemplateFiles, string, RegExp][] = [
  ["a file beside the templates", { quarterly: QUARTERLY }, "README.md", /a folder of its own/],
  ["a built-in template's name", { report: QUARTERLY }, "report", /A built-in template/],
  ["a name with capitals", { Quarterly: QUARTERLY }, "Quarterly", /name starts with/],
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
    { q: quarterly({ "template.json": manifest({}).replace("{", `{"__proto__":"${SECRET}",`) }) },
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
    const error = await refusal(templates, (dir) => {
      if (what === "a file beside the templates") writeFileSync(join(dir, "README.md"), SECRET);
      return dir;
    });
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
