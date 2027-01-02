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

/** Why `value` is no header or footer, whose logo may be one of `logos`, or undefined. */
function pageLineProblem(value: unknown, logos: readonly unknown[]): string | undefined {
  if (!isPlainObject(value)) return "is no JSON object";
  for (const [field, each] of Object.entries(value)) {
    if (field === "logo") {
      if (!logos.includes(each)) {
        const names = logos.map((logo) => JSON.stringify(logo));
        return `has a logo that is not ${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""}`;
      }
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
  header: (value) => pageLineProblem(value, [true, false, "left"]),
  footer: (value) => pageLineProblem(value, [true, false]),
  version: unchecked,
  fields: unchecked,
  entry: unchecked,
  blockLimits: unchecked,
  page: unchecked,
  turnsSections: unchecked,
};

/** What a manifest says: its right fields, and why each other one is wrong. */
export interface ReadManifest {
  readonly manifest: Manifest;
  readonly problems: readonly string[];
  /** Whether it says what the template extends: a field it does not know may be that one misspelt. */
  readonly tellsBase: boolean;
}

/** Reads the manifest in `text`, the file at `at`. Throws an OperatorFolderError for no JSON object. */
export function manifestIn(text: string, at: string): ReadManifest {
  let given: unknown;
  try {
    given = JSON.parse(text);
  } catch {
    throw new OperatorFolderError(at, "The file is not valid JSON.");
  }
  if (!isPlainObject(given)) throw new OperatorFolderError(at, "It is not a JSON object.");
  const right: [field: string, value: unknown][] = [];
  const problems: string[] = [];
  let tellsBase = true;
  for (const [field, value] of Object.entries(given)) {
    const isKnown = Object.hasOwn(FIELDS, field);
    const wrong = isKnown ? FIELDS[field as keyof Manifest](value) : undefined;
    if (isKnown && wrong === undefined) {
      right.push([field, value]);
      continue;
    }
    if (!isKnown || field === "extends") tellsBase = false;
    const known = Object.keys(FIELDS).join(", ");
    problems.push(
      isKnown
        ? `Its ${field} ${wrong ?? ""}.`
        : `"${printableName(field)}" is no field of it: ${known}.`,
    );
  }
  return { manifest: Object.fromEntries(right), problems, tellsBase };
}
