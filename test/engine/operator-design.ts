// A design and a logo for the tests: as values, as the look of a template, and in the files of one.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TokenDocument } from "../../src/engine/index.ts";
import { builtinTemplates } from "../../src/engine/templates/builtin.ts";
import type { Catalogue } from "../../src/engine/templates/catalogue.ts";

/** A design with these tokens. */
export const designOf = (tokens: object) => ({ schemaVersion: 1, tokens }) as TokenDocument;

/** The options of a render whose default template is `report` in this design, with the templates `others` too. */
export const wearing = (design: TokenDocument | undefined, others: Catalogue = {}) => {
  const catalogue = { ...builtinTemplates(), ...others };
  const { report } = catalogue;
  if (report === undefined || design === undefined) return { catalogue };
  const worn = { ...report, name: "worn", look: { design } };
  return { catalogue: { ...catalogue, worn }, defaultTemplate: "worn" };
};

/** A colour token of these channels, from 0 to 1. */
export const colour = (...components: number[]) => ({
  $type: "color",
  $value: { colorSpace: "srgb", components },
});

/** A colour of these channels as a document prints it. */
export const printed = (...components: number[]) =>
  `#${components.map((each) => (each * 255).toString(16).padStart(2, "0")).join("")}`;

/** The accent a document prints in: the last one of its stylesheet wins. */
export const accentOf = (html: string) =>
  [...html.matchAll(/--ps-color-accent: ([^;]+);/g)].at(-1)?.[1];

/** A length token in points. */
export const points = (value: number) => ({ $type: "dimension", $value: { value, unit: "pt" } });

/** A design with this accent alone. */
export const accent = (...components: number[]) =>
  designOf({ color: { accent: colour(...components) } });

/** An SVG logo with a bar of the width `bar`, which tells one from another. */
export const logoOf = (bar: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 20"><rect width="${String(bar)}" height="20"/></svg>`;

/** A folder for templates.dir whose template `company` has a design and a logo, and how to change them. */
export function companyFolder(design: unknown = accent(1, 0, 0), logo = logoOf(10)) {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-company-"));
  const files = { design: join(dir, "company/design.json"), logo: join(dir, "company/logo.svg") };
  mkdirSync(join(dir, "company"));
  const write = (file: keyof typeof files, content: unknown) => {
    const text = typeof content === "string" ? content : JSON.stringify(content);
    writeFileSync(files[file], text);
  };
  write("design", design);
  write("logo", logo);
  return {
    dir,
    /** The variables that make `company` the look of every report. */
    env: { PAGESTONE_TEMPLATES_DIR: dir, PAGESTONE_TEMPLATES_DEFAULT: "company" },
    /** The same as the configuration file has it. */
    layer: { templates: { dir, default: "company" } },
    write,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A request with a cover without a logo of its own, which names no template. */
export const COVERED = {
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    title: "Covered",
    sections: [{ blocks: [{ type: "cover", title: "Covered" }] }],
  },
};

/** The same without the cover. */
export const PLAIN = {
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    title: "Plain",
    sections: [{ blocks: [{ type: "text", format: "markdown", content: "Text" }] }],
  },
};
