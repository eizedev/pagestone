// The operator's own templates for the tests: a folder for templates.dir made from a map of
// template folders to their files, and the example template of docs/concepts/template-layout.md, read
// from the page itself, so the page's example is the one the tests render.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The files of each template's folder, by the folder's name. */
export type TemplateFiles = Record<string, Record<string, string | Buffer>>;

/** A temporary folder for templates.dir with these templates, removed by `remove`. */
export function templateFolder(templates: TemplateFiles): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-templates-"));
  for (const [name, files] of Object.entries(templates)) {
    mkdirSync(join(dir, name));
    for (const [file, content] of Object.entries(files))
      writeFileSync(join(dir, name, file), content);
  }
  return {
    dir,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const PAGE = readFileSync(
  new URL("../../../docs/concepts/template-layout.md", import.meta.url),
  "utf8",
);

/** The code block of `language` in the page's section on own templates that follows `before`. */
function block(language: string, before: string): string {
  const section = PAGE.slice(PAGE.indexOf("## An example"));
  const from = section.indexOf(before);
  const match = new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\`\`\``).exec(section.slice(from));
  if (from === -1 || match?.[1] === undefined)
    throw new Error(`no ${language} block after ${before}`);
  return match[1];
}

/** The example template `quarterly` of the templates page, as its three files. */
export const QUARTERLY: Record<string, string> = {
  "template.json": block("json", "`template.json` says"),
  "quarterly.liquid": block("liquid", "`quarterly.liquid` places"),
  "quarterly.css": block("css", "`quarterly.css` takes"),
};

/** The element the templates page puts around a section, so its pages can turn. */
export const TURNING =
  /```liquid\n(<section\{% if section\.orientation %\}.*)\n```/.exec(PAGE)?.[1] ?? "";

/** What a file holds, which no problem may show. */
export const SECRET = "SECRET-CONTENT-7f3a";

/** The example template with `change` laid over its files. */
export const quarterly = (change: Record<string, string | Buffer> = {}) => ({
  ...QUARTERLY,
  ...change,
});
