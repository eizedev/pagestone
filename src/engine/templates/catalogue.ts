// The templates an operator offers, by name. A request picks one by its name; the name is looked up
// as an own property of a map without a prototype, so a name such as `constructor` finds nothing.
// Each template has a version and a contract: the fields of the render it expects. createCatalogue
// is the one check of a template, whether it is built in, read from templates.dir (folder.ts) or
// given by code that uses the engine.
import type { BlockLimits } from "../blocks/limits.ts";
import { LIMITS } from "../schema/limits.ts";
import { brokenNamed, type BrokenEntry } from "../util/operator-folder.ts";
import type { Look } from "./look.ts";
import type { TemplatePage } from "./page-room.ts";
import type { TemplatePicture } from "./pictures.ts";
import { TemplateError } from "./limits.ts";

/** A template's name and the names of its files: lower-case letters, digits, `-`, `_` and `.`. */
export const TEMPLATE_NAME_PATTERN = "^[a-z0-9][a-z0-9._-]*$";
const NAME = new RegExp(TEMPLATE_NAME_PATTERN, "u");

/** TEMPLATE_NAME_PATTERN in words, as a problem says it. */
const NAME_RULE =
  "starts with a lower-case letter or a digit, then holds only those, -, _ and dots";

/** What is wrong with the name of a template, as a sentence, or undefined for one it can have. */
export function templateNameProblem(name: string): string | undefined {
  if (NAME.test(name) && name.length <= LIMITS.template) return undefined;
  return `A template's name ${NAME_RULE}, at most ${String(LIMITS.template)} characters.`;
}

/** The longest name of a template's file: a short word, as a partial is named in the template. */
const FILE_NAME_LENGTH = 64;

const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;

/**
 * The fields a render gives a template; docs/concepts/templates.md says what each holds. A
 * template's contract names the ones it uses, each required or optional; it gets only those. An
 * operator's own templates (folder.ts) use them, so these names are public interface
 * (docs/versioning.md).
 */
export const TEMPLATE_FIELDS = ["title", "lang", "sections", "stylesheet"] as const;

export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

/** A template an operator offers. */
export interface Template {
  /** The name a request picks it by. */
  readonly name: string;
  /** Its version, `major.minor.patch`. */
  readonly version: string;
  /**
   * Its contract: the fields it expects (TEMPLATE_FIELDS). A render without a required one fails
   * before the template runs; an optional one may be missing, and the template tests it with `if`.
   */
  readonly fields: Readonly<Partial<Record<TemplateField, "required" | "optional">>>;
  /** The file the render starts with: one of `files`. */
  readonly entry: string;
  /** Its Liquid files by name. A partial is included by its name, written without quotes. */
  readonly files: Readonly<Record<string, string>>;
  /**
   * Block limits its page holds, in place of the defaults (TEMPLATE_BLOCK_LIMITS names which): a
   * landscape page prints more columns of a pivot. A limit the operator sets for the render wins.
   */
  readonly blockLimits?: Readonly<Partial<Record<TemplateBlockLimit, number>>>;
  /**
   * The page its tables print on, the design's or the design's turned to landscape, when its CSS
   * prints each row of a table no lower than the design's tokens make it, as the built-in templates
   * do. With it, the rows of a report's tables count towards its pages before printing
   * (templates/page-room.ts); without it, only the print counts them.
   */
  readonly page?: TemplatePage;
  /**
   * Whether it turns the pages of a section: it gives a section with an `orientation` the class
   * `ps-section-<orientation>` (section-page.ts). Needs `page`. Without it, every section prints on
   * the template's page, with a warning where a report asks for the other one.
   */
  readonly turnsSections?: boolean;
  /** One line for the list of the templates. */
  readonly description?: string;
  /** The stylesheets that print after everything else, by `<template>/layout.css`, the base's first. */
  readonly styles?: Readonly<Record<string, string>>;
  /** What it sets besides its layout, over the look of `base`. */
  readonly look?: Look;
  /** The pictures its files place by name, those of `base` among them. */
  readonly pictures?: Readonly<Record<string, TemplatePicture>>;
  /** The template it extends; undefined for a built-in one and one that stands alone. */
  readonly base?: Template;
  /** The files of its own folder as they were read, for the last good state (settings/last-good.ts). */
  readonly source?: Readonly<Record<string, Uint8Array>>;
  /** The font-size token for a built-in template's line items total when it differs from the body. */
  readonly lineItemsTotalSize?: "font.size.h3";
}

/** The block limits a template may set: those its page decides. */
const TEMPLATE_BLOCK_LIMITS = [
  "pivotValueColumns",
] as const satisfies readonly (keyof BlockLimits)[];

type TemplateBlockLimit = (typeof TEMPLATE_BLOCK_LIMITS)[number];

/** The templates by name, in a map without a prototype. */
export type Catalogue = Readonly<Record<string, Template>>;

/** Whether a value from the operator is a map of names: an object, not null and not an array. */
function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** What of a template a problem is about: its name, its contract and settings, or one of its files. */
export type TemplatePart = "name" | "contract" | { readonly file: string };

/**
 * A template that is not well-formed: its name, what is wrong in a few words, and what of it the
 * problem is about. It is a TypeError, as a programmer's mistake in code that builds a catalogue;
 * folder.ts turns it into the operator's problem.
 */
export class TemplateDefinitionError extends TypeError {
  readonly template: string;
  readonly reason: string;
  readonly about: TemplatePart;

  constructor(template: string, reason: string, about: TemplatePart) {
    super(`Template ${template}: ${reason}`);
    this.name = "TemplateDefinitionError";
    this.template = template;
    this.reason = reason;
    this.about = about;
  }
}

function invalid(name: string, why: string, about: TemplatePart = "contract"): never {
  throw new TemplateDefinitionError(name, why, about);
}

/** A copy of a template's files in a map without a prototype, each name checked. */
function fileMap(template: Template): Readonly<Record<string, string>> {
  const files = Object.create(null) as Record<string, string>;
  for (const [name, source] of Object.entries(template.files)) {
    if (!NAME.test(name) || name.length > FILE_NAME_LENGTH) {
      const rule = `at most ${String(FILE_NAME_LENGTH)} characters`;
      invalid(template.name, `a file name ${NAME_RULE}, ${rule}`, { file: name });
    }
    if (typeof source !== "string") invalid(template.name, "a file is text", { file: name });
    files[name] = source;
  }
  // the entry comes from the operator too: checked as unknown, first as text
  const entry: unknown = template.entry;
  if (typeof entry !== "string" || !Object.hasOwn(files, entry)) {
    invalid(template.name, "its entry is not one of its files");
  }
  return Object.freeze(files);
}

/** A copy of a template's block limits, each a limit a template may set, as a whole number over 0. */
function limitMap(template: Template): NonNullable<Template["blockLimits"]> {
  // block limits come from the operator: checked as unknown, first as a map of names
  const limits: unknown = template.blockLimits;
  if (!isMap(limits)) invalid(template.name, "its block limits are a map of names to numbers");
  for (const [limit, value] of Object.entries(limits)) {
    const known = (TEMPLATE_BLOCK_LIMITS as readonly string[]).includes(limit);
    if (!known || !Number.isSafeInteger(value) || (value as number) < 1) {
      invalid(
        template.name,
        `its block limits hold only ${TEMPLATE_BLOCK_LIMITS.join(", ")}, each a whole number of at least 1`,
      );
    }
  }
  return Object.freeze({ ...template.blockLimits });
}

/** Checks `turnsSections`, which comes from the operator too: a flag, for a template on a known page. The stylesheet turns the page. */
function checkTurns({ name, page, fields, turnsSections }: Template): void {
  const given: unknown = turnsSections;
  if (given === undefined || given === false) return;
  if (given !== true) invalid(name, "its turnsSections is true or false");
  if (page === undefined) invalid(name, "a template that turns sections names its page");
  if (!Object.hasOwn(fields, "stylesheet"))
    invalid(name, "a template that turns sections takes the field stylesheet");
}

/** The catalogue of the templates; throws a TypeError on a template that is not well-formed. */
export function createCatalogue(templates: readonly Template[]): Catalogue {
  const catalogue = Object.create(null) as Record<string, Template>;
  for (const template of templates) {
    const { name, version, fields } = template;
    if (!NAME.test(name) || name.length > LIMITS.template) {
      const rule = `at most ${String(LIMITS.template)} characters`;
      invalid(name, `a template's name ${NAME_RULE}, ${rule}`, "name");
    }
    if (Object.hasOwn(catalogue, name)) invalid(name, "offered twice");
    // the version comes from the operator: checked as unknown, first as text
    const given: unknown = version;
    if (typeof given !== "string" || !VERSION.test(given)) {
      invalid(name, "its version is major.minor.patch, such as 1.0.0");
    }
    // fields come from the operator: checked as unknown, first as a map of names
    const offered: unknown = fields;
    if (!isMap(offered)) invalid(name, "its fields are a map of names to required or optional");
    for (const [field, need] of Object.entries(offered)) {
      const known = (TEMPLATE_FIELDS as readonly string[]).includes(field);
      if (!known || (need !== "required" && need !== "optional")) {
        invalid(
          name,
          `its fields are some of ${TEMPLATE_FIELDS.join(", ")}, each required or optional`,
        );
      }
    }
    if (template.page !== undefined && !["portrait", "landscape"].includes(template.page)) {
      invalid(name, "its page is portrait or landscape");
    }
    checkTurns(template);
    const totalSize: unknown = template.lineItemsTotalSize;
    if (totalSize !== undefined && totalSize !== "font.size.h3") {
      invalid(name, "its line items total size is font.size.h3");
    }
    catalogue[name] = Object.freeze({
      ...template,
      fields: Object.freeze({ ...fields }),
      files: fileMap(template),
      ...(template.blockLimits === undefined ? {} : { blockLimits: limitMap(template) }),
    });
  }
  return Object.freeze(catalogue);
}

/**
 * The template of a name, or a TemplateError: "template-broken", with what is wrong, for one of
 * `broken`, else "template-unknown".
 */
export function findTemplate(
  catalogue: Catalogue,
  name: string,
  broken: readonly BrokenEntry[] = [],
): Template {
  return found(catalogue, name, broken, {
    broken: "The template is broken",
    unknown: "No template of this name.",
  });
}

/**
 * The template `name` of the setting templates.default, for a request that names none. Its problem
 * says so and names it: whoever sent the request named no template.
 */
export function findDefault(
  catalogue: Catalogue,
  name: string,
  broken: readonly BrokenEntry[] = [],
): Template {
  return found(catalogue, name, broken, {
    broken: `The operator's default template, ${name}, is broken`,
    unknown: `The operator's default template, ${name}, does not exist.`,
  });
}

/** The most problems of a broken template a message names. */
const PROBLEMS_SHOWN = 3;

/** Why the template `broken` cannot be used: the file, its place in it and the reason of each problem. */
export function reasonOf({ file, problems, more: cut }: BrokenEntry): string {
  const shown = problems.slice(0, PROBLEMS_SHOWN).map((problem) => {
    const place = problem.path === "" ? "" : ` at ${problem.path}`;
    return `${problem.file ?? file}${place}: ${problem.message}`;
  });
  const more = problems.length - shown.length;
  return [
    ...shown,
    ...(more > 0 ? [`It has ${cut ? "at least " : ""}${String(more)} more.`] : []),
  ].join(" ");
}

/** The template `name`, or a TemplateError whose message starts with the one of `says` that fits. */
function found(
  catalogue: Catalogue,
  name: string,
  broken: readonly BrokenEntry[],
  says: { readonly broken: string; readonly unknown: string },
): Template {
  // an own property only: Object.prototype's names are no templates
  const template = Object.hasOwn(catalogue, name) ? catalogue[name] : undefined;
  if (template !== undefined) return template;
  const entry = brokenNamed(broken, name);
  if (entry !== undefined) {
    throw new TemplateError("template-broken", `${says.broken}, ${reasonOf(entry)}`);
  }
  const offered = Object.keys(catalogue).join(", ");
  throw new TemplateError("template-unknown", `${says.unknown} Use one of: ${offered}.`);
}
