// An operator's fonts for tests: the boxes of files/make.py, where every character prints 0.9 em
// wide, and 1 em in bold, so a text's width says which font it was measured and printed in.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFont } from "../../../src/engine/fonts/font-file.ts";
import type { OperatorFonts } from "../../../src/engine/fonts/folder.ts";
import { designOf } from "../operator-design.ts";

export const FORMATS = ["ttf", "otf", "woff", "woff2"] as const;

/** The content of `file` in files/, such as `boxes-regular.ttf`. */
export const fontFile = (file: string): Buffer =>
  readFileSync(new URL(`files/${file}`, import.meta.url));

/** The font files of the names `files`, read as the folder reads them. */
export const fontsOf = (...files: readonly string[]): OperatorFonts =>
  Object.fromEntries(files.map((file) => [file, readFont(fontFile(file))]));

/** The family of the boxes in TTF files. */
export const BOXES = "Boxes TTF";

/** The design that prints its text in the families `names`. */
export const inFont = (...names: string[]) =>
  designOf({ font: { family: { body: { $type: "fontFamily", $value: names } } } });

/** A temporary folder with the boxes' `files`, and how to change it. */
export function fontFolder(...files: readonly string[]) {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-fonts-"));
  const write = (name: string, content: string | Uint8Array) => {
    writeFileSync(join(dir, name), content);
  };
  const removeFile = (name: string) => {
    rmSync(join(dir, name));
  };
  for (const file of files) write(file, fontFile(file));
  return {
    dir,
    write,
    removeFile,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A font of the boxes in another weight. */
export const weighing = (weight: number) => ({
  ...readFont(fontFile("boxes-regular.ttf")),
  weight,
});
