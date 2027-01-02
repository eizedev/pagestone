// The operator's design and logo in files, for the tests of design.file and branding.logo.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TokenDocument } from "../../src/engine/index.ts";

/** A design with these tokens. */
export const designOf = (tokens: object) => ({ schemaVersion: 1, tokens }) as TokenDocument;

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

/** A temporary folder with `design.json` and `logo.svg`, and how to change them. */
export function companyFolder(design: unknown = accent(1, 0, 0), logo = logoOf(10)) {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-company-"));
  const files = { design: join(dir, "design.json"), logo: join(dir, "logo.svg") };
  const write = (file: keyof typeof files, content: unknown) => {
    const text = typeof content === "string" ? content : JSON.stringify(content);
    writeFileSync(files[file], text);
  };
  write("design", design);
  write("logo", logo);
  return {
    ...files,
    dir,
    write,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A request with a cover that sends no logo, no design and no template. */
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
