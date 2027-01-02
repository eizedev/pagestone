// What the tests of a template's look share: a folder of templates as it is read, and what one of them
// makes of a report.
import { type TestContext } from "node:test";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { RenderWarning } from "../../../src/engine/index.ts";
import type { RenderRequest, Report } from "../../../src/engine/schema/types.ts";
import { renderDocument, type DocumentOptions } from "../../../src/engine/templates/document.ts";
import { readTemplateFolder, type TemplateReading } from "../../../src/engine/templates/folder.ts";
import { accent } from "../operator-design.ts";
import { templateFolder, type TemplateFiles } from "./own.ts";

/** A design.json with this accent. */
export const design = (...components: number[]) => JSON.stringify(accent(...components));
/** A template.json with these fields. */
export const manifest = (fields: object) => JSON.stringify(fields);

/** A report with a cover. */
export const REPORT: Report = {
  schemaVersion: 1,
  title: "Q3",
  sections: [{ title: "Overview", blocks: [{ type: "cover", title: "Q3" }] }],
};

/** The templates of a folder with `templates`, and what one of them makes of `report`. */
export async function offered(
  t: TestContext,
  templates: TemplateFiles,
  reading: TemplateReading = {},
) {
  const folder = templateFolder(templates);
  t.after(folder.remove);
  const read = await readTemplateFolder(folder.dir, reading);
  const warnings: RenderWarning[] = [];
  const context = {
    locale: resolveLocale({ tag: "en-GB" }),
    data: () => undefined,
    warn: (warning: RenderWarning) => void warnings.push(warning),
  };
  const print = (
    template: RenderRequest["template"],
    report = REPORT,
    options: DocumentOptions = {},
  ) =>
    renderDocument({ report, ...(template !== undefined && { template }) }, context, {
      ...options,
      catalogue: read.catalogue,
      brokenTemplates: read.broken,
      ...(reading.defaultTemplate !== undefined && { defaultTemplate: reading.defaultTemplate }),
    });
  return { ...read, dir: folder.dir, print, warnings };
}

/** The widths of the bars (logoOf) in the drawings that `part` of a document holds. */
export const barsIn = (part: string) =>
  [...part.matchAll(/data:image\/svg\+xml;base64,([^")]+)/g)].map(([, content = ""]) =>
    Number(/rect width="(\d+)"/.exec(Buffer.from(content, "base64").toString())?.[1]),
  );
