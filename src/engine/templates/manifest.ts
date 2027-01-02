// template.json, the optional file that says what a template is besides its other files: which template
// it extends, its header and footer, and for a layout of its own, what that layout needs. Its shape is
// checked here; createCatalogue checks the fields of a layout.
import { isPlainObject } from "../util/plain-object.ts";
import { OperatorFolderError } from "../util/operator-folder.ts";
import { printableName, UNPRINTABLE } from "../util/printable.ts";
import type { Template } from "./catalogue.ts";
import type { PageLine } from "./look.ts";

export const MANIFEST = "template.json";

/** The Liquid file that takes the place of the base's layout where the manifest names no entry. */
export const LAYOUT = "layout.liquid";

export interface Manifest extends Partial<
  Pick<Template, "version" | "fields" | "entry" | "blockLimits" | "page" | "turnsSections">
> {
  readonly extends?: string;
  readonly description?: string;
  readonly header?: PageLine;
  readonly footer?: PageLine;
}

/** The most characters of a description, a header's text and a footer's text: one line of a page. */
const LINE_LENGTH = 200;

/** Why `value` is no line of text, or undefined. */
function lineProblem(value: unknown): string | undefined {
  if (typeof value !== "string") return "is no text";
  if (value.length > LINE_LENGTH) return `has more than ${String(LINE_LENGTH)} characters`;
  return value.search(UNPRINTABLE) === -1
    ? undefined
    : "holds a line break or another control character";
}

/** Why `value` is no header or footer, or undefined. */
function pageLineProblem(value: unknown): string | undefined {
  if (!isPlainObject(value)) return "is no JSON object";
  for (const [field, each] of Object.entries(value)) {
    if (field === "logo") {
      if (typeof each !== "boolean") return "has a logo that is not true or false";
    } else if (field === "text") {
      const wrong = lineProblem(each);
      if (wrong !== undefined) return `has a text that ${wrong}`;
    } else return `has the field "${printableName(field)}": it takes logo and text`;
  }
  return undefined;
}

const unchecked = () => undefined;

/** The fields of a manifest, each with why its value is none, where createCatalogue does not say it. */
const FIELDS: Readonly<Record<keyof Manifest, (value: unknown) => string | undefined>> = {
  extends: (value) => (typeof value === "string" ? undefined : "is not the name of a template"),
  description: lineProblem,
  header: pageLineProblem,
  footer: pageLineProblem,
  version: unchecked,
  fields: unchecked,
  entry: unchecked,
  blockLimits: unchecked,
  page: unchecked,
  turnsSections: unchecked,
};

/** The manifest in `text`, the file at `at`. Throws an OperatorFolderError for anything else. */
export function manifestIn(text: string, at: string): Manifest {
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new OperatorFolderError(at, "The file is not valid JSON.");
  }
  if (!isPlainObject(manifest)) throw new OperatorFolderError(at, "It is not a JSON object.");
  for (const [field, value] of Object.entries(manifest)) {
    if (!Object.hasOwn(FIELDS, field)) {
      const known = Object.keys(FIELDS).join(", ");
      throw new OperatorFolderError(at, `"${printableName(field)}" is no field of it: ${known}.`);
    }
    const wrong = FIELDS[field as keyof Manifest](value);
    if (wrong !== undefined) throw new OperatorFolderError(at, `Its ${field} ${wrong}.`);
  }
  return manifest;
}
