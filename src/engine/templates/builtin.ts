// The templates that come with Pagestone. The default templates of #20 join `report` here.
import { readFileSync } from "node:fs";
import { createCatalogue, type Catalogue, type Template } from "./catalogue.ts";

/** The template a render uses when the request names none. */
export const DEFAULT_TEMPLATE = "report";

function files(...names: string[]): Record<string, string> {
  return Object.fromEntries(
    names.map((name) => [name, readFileSync(new URL(`builtin/${name}`, import.meta.url), "utf8")]),
  );
}

/** A plain report: an optional title, then each section with its title and its blocks. */
const REPORT = (): Template => ({
  name: "report",
  version: "0.1.0",
  fields: { title: "optional", lang: "required", sections: "required", stylesheet: "required" },
  entry: "report.liquid",
  files: files("report.liquid", "report.css"),
});

let catalogue: Catalogue | undefined;

/** The built-in templates, read once. */
export function builtinTemplates(): Catalogue {
  catalogue ??= createCatalogue([REPORT()]);
  return catalogue;
}
