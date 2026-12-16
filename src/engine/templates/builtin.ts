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
  extra: Pick<Template, "blockLimits"> = {},
): Template {
  const entry = `${name}.liquid`;
  return {
    name,
    version,
    fields: FIELDS,
    entry,
    files: files(entry, ...own, ...SHARED),
    ...extra,
  };
}

/**
 * The built-in templates, in the order the docs list them (docs/concepts/templates.md). A
 * landscape page holds more columns of a pivot: on A4 with the default design, five-digit values
 * with a row label and a total column stayed on one line up to 8 columns portrait and 13
 * landscape, about 1.5 times as many, as the page is 1.5 times as wide. So 18, 1.5 times the 12
 * of a portrait page (blocks/limits.ts).
 */
const BUILTIN = (): Template[] => [
  builtin("report", "0.2.0", []),
  builtin("report-landscape", "0.1.0", ["landscape.css"], {
    blockLimits: { pivotValueColumns: 18 },
  }),
  builtin("sla", "0.1.0", ["sla.css"]),
  builtin("invoice", "0.1.0", ["invoice.css"]),
  builtin("documentation", "0.1.0", ["documentation.css"]),
];

let catalogue: Catalogue | undefined;

/** The built-in templates, read once. */
export function builtinTemplates(): Catalogue {
  catalogue ??= createCatalogue(BUILTIN());
  return catalogue;
}
