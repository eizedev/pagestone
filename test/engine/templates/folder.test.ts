// The operator's own templates from templates.dir: each folder one template beside the built-in
// ones, read within limits, a link followed only within the folder, and the limits the templates
// reference states. folder-problems.test.ts holds what cannot be used.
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
} from "../../../src/engine/templates/folder.ts";
import { TEMPLATE_LIMITS } from "../../../src/engine/templates/limits.ts";
import { OperatorFolderError } from "../../../src/engine/util/operator-folder.ts";
import { QUARTERLY, quarterly, SECRET, templateFolder, TURNING } from "./own.ts";

const CONTEXT = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
const REPORT: Report = {
  schemaVersion: 1,
  title: "Q3",
  sections: [{ title: "Overview", blocks: [{ type: "text", format: "markdown", content: "Hi" }] }],
};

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

test("the templates page's section element turns the pages of an own template", async () => {
  const liquid = (QUARTERLY["quarterly.liquid"] ?? "")
    .replace("{% for section in sections %}", `{% for section in sections %}${TURNING}`)
    .replace("{% endfor %}\n{% endfor %}", "{% endfor %}</section>\n{% endfor %}");
  const manifest = JSON.parse(QUARTERLY["template.json"] ?? "") as object;
  const turning = JSON.stringify({ ...manifest, page: "portrait", turnsSections: true });
  const folder = templateFolder({
    q: quarterly({ "template.json": turning, "quarterly.liquid": liquid }),
  });
  try {
    const catalogue = await readTemplateFolder(folder.dir);
    const report: Report = {
      ...REPORT,
      sections: [...REPORT.sections, { title: "Wide", orientation: "landscape", blocks: [] }],
    };
    const html = await renderDocument({ report, template: "q" }, CONTEXT, { catalogue });
    assert.equal(html.match(/<section class="ps-section-landscape">/g)?.length, 1);
    assert.match(html, /@page ps-landscape/);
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
    assert.ok(error instanceof OperatorFolderError);
    assert.equal(error.at, "second/page.css");
    assert.match(error.message, /leads out of templates\.dir/);
    assert.ok(!error.message.includes(outside.dir));
  } finally {
    folder.remove();
    outside.remove();
  }
});

test("the folder's limits are those the templates reference states", () => {
  assert.equal(TEMPLATE_FOLDER_LIMITS.templateBytes, TEMPLATE_LIMITS.parseChars);
  const page = readFileSync(
    new URL("../../../docs/reference/templates.md", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  const { templates, files, manifestBytes, templateBytes } = TEMPLATE_FOLDER_LIMITS;
  assert.ok(page.includes(`at most ${String(templates)} templates`));
  assert.ok(page.includes(`a template at most ${String(files)} files`));
  assert.ok(page.includes(`at most ${String(manifestBytes / 1024)} KiB`));
  assert.ok(page.includes(`at most ${templateBytes.toLocaleString("en-US")} bytes together`));
});
