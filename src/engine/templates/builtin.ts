// The templates that come with Pagestone: a report, on portrait and on landscape pages, a service
// level report, an invoice and documentation. They share the page and the titles (builtin/).
import { readFileSync } from "node:fs";
import { createCatalogue, type Catalogue, type Template } from "./catalogue.ts";
import { PAGE_BLOCK_LIMITS } from "./section-page.ts";

/** The template a render uses when the request names none. */
export const DEFAULT_TEMPLATE = "report";

function files(...names: string[]): Record<string, string> {
  return Object.fromEntries(
    names.map((name) => [name, readFileSync(new URL(`builtin/${name}`, import.meta.url), "utf8")]),
  );
}

/** The files every built-in template is made of: the page, the titles and the sections. */
const SHARED = ["document.liquid", "page.css", "titles.css"];

/** The fields of every built-in template: they place the report's title and sections. */
const FIELDS: Template["fields"] = {
  title: "optional",
  lang: "required",
  sections: "required",
  stylesheet: "required",
};

/** A built-in template: its entry, its own files beside the shared ones, and what it sets. */
function builtin(
  name: string,
  version: string,
  own: readonly string[],
  description: string,
  extra: Pick<Template, "blockLimits" | "page" | "lineItemsTotalSize"> = {},
): Template {
  const entry = `${name}.liquid`;
  return {
    name,
    version,
    description,
    fields: FIELDS,
    entry,
    files: files(entry, ...own, ...SHARED),
    // their CSS prints a table's rows as the design's tokens make them (page-room.ts)
    page: "portrait",
    turnsSections: true,
    ...extra,
  };
}

/** The built-in templates, in the order the docs list them (docs/concepts/templates.md). */
const BUILTIN = (): Template[] => [
  builtin("report", "0.3.0", [], "A plain report on portrait pages."),
  builtin("report-landscape", "0.2.0", ["landscape.css"], "A plain report on landscape pages.", {
    blockLimits: PAGE_BLOCK_LIMITS.landscape,
    page: "landscape",
  }),
  builtin("sla", "0.2.0", ["sla.css"], "A service level report with its key figures as cards."),
  builtin("invoice", "0.2.0", ["invoice.css"], "An invoice or a letter.", {
    lineItemsTotalSize: "font.size.h3",
  }),
  builtin("documentation", "0.2.0", ["documentation.css"], "Documentation with numbered sections."),
];

let catalogue: Catalogue | undefined;

/** The built-in templates, read once. */
export function builtinTemplates(): Catalogue {
  catalogue ??= createCatalogue(BUILTIN());
  return catalogue;
}

/** The operator's own templates of `catalogue`: those that are not built in. */
export function ownTemplates(catalogue: Catalogue): Catalogue {
  const builtin = builtinTemplates();
  return Object.fromEntries(
    Object.entries(catalogue).filter(([name]) => !Object.hasOwn(builtin, name)),
  );
}
