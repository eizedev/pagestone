// The templates that come with Pagestone: a report, on portrait and on landscape pages, a service
// level report, an invoice and documentation. They share the page and the titles (builtin/).
import { readFileSync } from "node:fs";
import { createCatalogue, type Catalogue, type Template } from "./catalogue.ts";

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
  extra: Pick<Template, "blockLimits" | "page" | "lineItemsTotalSize"> = {},
): Template {
  const entry = `${name}.liquid`;
  return {
    name,
    version,
    fields: FIELDS,
    entry,
    files: files(entry, ...own, ...SHARED),
    // their CSS prints a table's rows as the design's tokens make them (page-room.ts)
    page: "portrait",
    ...extra,
  };
}

/** The built-in templates, in the order the docs list them (docs/concepts/templates.md). */
const BUILTIN = (): Template[] => [
  builtin("report", "0.2.0", []),
  // A landscape page is 1.5 times as wide, and fits about 1.5 times as many columns: measured, 13
  // instead of 8 on one line (pivotValueColumns in blocks/limits.ts). So 18, 1.5 times the 12 of
  // a portrait page.
  builtin("report-landscape", "0.1.0", ["landscape.css"], {
    blockLimits: { pivotValueColumns: 18 },
    page: "landscape",
  }),
  builtin("sla", "0.1.0", ["sla.css"]),
  builtin("invoice", "0.1.0", ["invoice.css"], {
    lineItemsTotalSize: "font.size.h3",
  }),
  builtin("documentation", "0.1.0", ["documentation.css"]),
];

let catalogue: Catalogue | undefined;

/** The built-in templates, read once. */
export function builtinTemplates(): Catalogue {
  catalogue ??= createCatalogue(BUILTIN());
  return catalogue;
}
