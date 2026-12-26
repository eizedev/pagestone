// The operator's own templates, from the folder the setting templates.dir names
// (docs/concepts/templates.md#your-own-templates). Each folder in it is one template, named after
// the folder: a manifest, template.json, with what the template is besides its files, and its
// Liquid and CSS files beside it. Everything is read once, when an interface reads its settings,
// within TEMPLATE_FOLDER_LIMITS, checked by createCatalogue as the built-in templates are, and
// rendered once as a trial in the worker; a render reads no file. The first problem stops the
// reading: it names the template and the file, relative to the folder, never a file's content.
import { opendir, realpath, stat } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { isPlainObject } from "../util/plain-object.ts";
import { printableName } from "../util/printable.ts";
import { NotRegularFileError, readAtMost } from "../util/read-file.ts";
import { builtinTemplates } from "./builtin.ts";
import {
  createCatalogue,
  TemplateDefinitionError,
  type Catalogue,
  type Template,
  type TemplateField,
} from "./catalogue.ts";
import { runTemplate } from "./host.ts";
import { positionText, TEMPLATE_LIMITS, TemplateError } from "./limits.ts";

/** The limits of what is read from templates.dir, each checked before what it counts is read. */
export const TEMPLATE_FOLDER_LIMITS = Object.freeze({
  /** Templates in the folder: far more than the five built-in ones. */
  templates: 32,
  /** Files in one template's folder, its manifest included: the built-in ones have up to four. */
  files: 32,
  /** Bytes of one manifest: a few lines of JSON. */
  manifestBytes: 64 * 1024,
  /**
   * Bytes of one template's Liquid and CSS files together: what the worker parses for one render
   * (TEMPLATE_LIMITS.parseChars, at least one byte per character). A larger template could never
   * render.
   */
  templateBytes: TEMPLATE_LIMITS.parseChars,
});

/** The file in each template's folder that says what the template is besides its files. */
const MANIFEST = "template.json";

/** The kinds of file a template holds, as the built-in templates do. */
const KINDS = [".liquid", ".css"];

/** The fields of a manifest: those of a Template that are not its name or its files. */
const MANIFEST_FIELDS = ["version", "fields", "entry", "blockLimits", "page", "turnsSections"];

/**
 * Why templates.dir cannot be used: `at` is the template or its file the problem is about,
 * relative to the folder, such as `quarterly/template.json`, or "" for the folder itself.
 */
export class TemplateFolderError extends Error {
  readonly at: string;

  constructor(at: string, message: string) {
    super(message);
    this.name = "TemplateFolderError";
    this.at = at;
  }
}

/** `at` as a problem names it: each part printable and short. */
const shownAt = (...parts: string[]) => parts.map(printableName).join("/");

/** Why a path cannot be read, in words. */
function unreadable(error: unknown, what: "file" | "folder"): string {
  if (error instanceof NotRegularFileError) return "It is not a regular file.";
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" ? `The ${what} does not exist.` : `The ${what} cannot be read.`;
}

/**
 * The names in `folder`, at most `max` of them, sorted; a hidden name, starting with `.`, is left
 * out without counting.
 */
async function namesIn(folder: string, max: number, at: string, what: string): Promise<string[]> {
  const names: string[] = [];
  let entries;
  try {
    entries = await opendir(folder);
  } catch (error) {
    throw new TemplateFolderError(at, unreadable(error, "folder"));
  }
  try {
    // closed by the loop, also when it stops early
    for await (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (names.length === max) {
        throw new TemplateFolderError(
          at,
          `It holds more than ${String(max)} ${what}, the most it may.`,
        );
      }
      names.push(entry.name);
    }
  } catch (error) {
    if (error instanceof TemplateFolderError) throw error;
    throw new TemplateFolderError(at, unreadable(error, "folder"));
  }
  return names.sort();
}

/**
 * The real path of `path`, inside the real folder `root`, and whether it is a folder: a link may
 * lead to another place in the folder, never out of it.
 */
async function inside(
  root: string,
  path: string,
  at: string,
  what: "file" | "folder" = "file",
): Promise<{ real: string; folder: boolean }> {
  let real: string;
  let folder: boolean;
  try {
    real = await realpath(path);
    folder = (await stat(real)).isDirectory();
  } catch (error) {
    throw new TemplateFolderError(at, unreadable(error, what));
  }
  // a root of "/" ends with the separator already
  if (!real.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new TemplateFolderError(at, "It is a link that leads out of templates.dir.");
  }
  return { real, folder };
}

/** The UTF-8 text of the file `path`, at most `bytes` bytes, or the problem `tooLarge`. */
async function textOf(path: string, bytes: number, at: string, tooLarge: string): Promise<string> {
  let content: Uint8Array;
  try {
    // the path's links are resolved (inside), so a link in its place now is refused
    content = await readAtMost(path, bytes + 1, { follow: false });
  } catch (error) {
    throw new TemplateFolderError(at, unreadable(error, "file"));
  }
  if (content.length > bytes) throw new TemplateFolderError(at, tooLarge);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    throw new TemplateFolderError(at, "The file is not UTF-8 text.");
  }
}

/** The fields of a template's manifest, checked for its shape; createCatalogue checks the values. */
async function manifestOf(root: string, folder: string, name: string) {
  const at = shownAt(name, MANIFEST);
  const { real: path } = await inside(root, join(folder, MANIFEST), at);
  const { manifestBytes } = TEMPLATE_FOLDER_LIMITS;
  const text = await textOf(
    path,
    manifestBytes,
    at,
    `It has more than ${String(manifestBytes)} bytes.`,
  );
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new TemplateFolderError(at, "The file is not valid JSON.");
  }
  if (!isPlainObject(manifest)) throw new TemplateFolderError(at, "It is not a JSON object.");
  for (const field of Object.keys(manifest)) {
    if (!MANIFEST_FIELDS.includes(field)) {
      const known = MANIFEST_FIELDS.join(", ");
      throw new TemplateFolderError(at, `"${printableName(field)}" is no field of it: ${known}.`);
    }
  }
  return manifest;
}

/** The Liquid and CSS files of the template `name` in `folder`, by name, within the limits. */
async function filesOf(root: string, folder: string, name: string, names: readonly string[]) {
  const files: Record<string, string> = {};
  let left = TEMPLATE_FOLDER_LIMITS.templateBytes;
  const tooLarge = `The template's files have more than ${String(left)} bytes together, the most the template worker parses.`;
  for (const file of names) {
    if (file === MANIFEST) continue;
    const at = shownAt(name, file);
    const { real: path, folder: nested } = await inside(root, join(folder, file), at);
    if (nested) {
      throw new TemplateFolderError(
        at,
        "It is a folder: a template's files lie directly in its own.",
      );
    }
    // the kind in any case: a name in capitals is the name's problem, which createCatalogue names
    if (!KINDS.includes(extname(file).toLowerCase())) {
      throw new TemplateFolderError(
        at,
        `A template holds only ${KINDS.join(" and ")} files and ${MANIFEST}.`,
      );
    }
    const text = await textOf(path, left, at, tooLarge);
    left -= Buffer.byteLength(text, "utf8");
    files[file] = text;
  }
  return files;
}

/** The problem of a template that createCatalogue refuses, at what it is about. */
function refused(error: TemplateDefinitionError, name: string): TemplateFolderError {
  const { about, reason } = error;
  const at =
    about === "name" ? shownAt(name) : shownAt(name, about === "contract" ? MANIFEST : about.file);
  return new TemplateFolderError(at, `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`);
}

/** The template in the folder `name` of `root`, checked as createCatalogue checks it. */
async function templateIn(root: string, name: string, builtin: Catalogue): Promise<Template> {
  const at = shownAt(name);
  const { real: folder, folder: isFolder } = await inside(root, join(root, name), at, "folder");
  if (!isFolder) {
    throw new TemplateFolderError(at, "It is not a folder: each template is a folder of its own.");
  }
  if (Object.hasOwn(builtin, name)) {
    throw new TemplateFolderError(
      at,
      "A built-in template has this name: give the folder another.",
    );
  }
  const names = await namesIn(folder, TEMPLATE_FOLDER_LIMITS.files, at, "files");
  if (!names.includes(MANIFEST)) {
    throw new TemplateFolderError(
      shownAt(name, MANIFEST),
      "The file does not exist: every template has one.",
    );
  }
  const manifest = await manifestOf(root, folder, name);
  const files = await filesOf(root, folder, name, names);
  // a template of its own, so a problem is about this one
  const template = { ...manifest, name, files } as unknown as Template;
  let checked: Template;
  try {
    checked = createCatalogue([template])[name] ?? template;
  } catch (error) {
    if (error instanceof TemplateDefinitionError) throw refused(error, name);
    throw error;
  }
  // the render starts with Liquid: a stylesheet as the entry would print as text
  if (extname(checked.entry) !== ".liquid") {
    throw new TemplateFolderError(shownAt(name, MANIFEST), "Its entry is a .liquid file.");
  }
  await tried(checked, name);
  return checked;
}

/**
 * What a trial render gives each field: the shortest report that prints, a title and one section
 * that holds one empty block, so the template's loops and its `if` on the title run.
 */
const TRIAL = {
  title: "Trial",
  lang: "en",
  sections: [{ title: "Trial", blocks: [""] }],
  stylesheet: "",
} satisfies Readonly<Record<TemplateField, unknown>>;

/**
 * The sections of the bare trial: a section prints with a title or with blocks, so one has a title
 * and no block, the other a block and no title.
 */
const BARE_SECTIONS = [{ title: "Trial", blocks: [] }, { blocks: [""] }];

/** The ways a section can turn. */
const WAYS = ["landscape", "portrait"] as const;

/**
 * The data of a trial render with the fields of a contract: TRIAL, or when `bare`, without what a
 * report may leave out. A render passes no optional field it does not offer.
 */
function trialData({ fields, turnsSections }: Template, bare: boolean): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [field, need] of Object.entries(fields) as [TemplateField, string][]) {
    if (bare && need === "optional") continue;
    data[field] = bare && field === "sections" ? BARE_SECTIONS : TRIAL[field];
  }
  if (!bare && turnsSections === true) {
    // both ways: a design's page may be wide already, and its sections turn upright
    data.sections = WAYS.flatMap((orientation) =>
      TRIAL.sections.map((section) => ({ ...section, orientation })),
    );
  }
  return data;
}

/**
 * Why a trial render failed: the field of the contracts the template used without having it, by
 * what its contract says of the field, or else the error's own message.
 */
function trialProblem(error: TemplateError, fields: Template["fields"]): string {
  const { field } = error;
  const need = field === undefined ? undefined : fields[field];
  // a required field is in every trial, so only an optional or a missing one can be the cause
  if (field === undefined || need === "required") return error.message;
  const why =
    need === "optional"
      ? `The template uses the optional field ${field} outside an {% if %}, and a report may leave it out.`
      : `The template uses the field ${field}, which its contract does not name: add it to fields in template.json.`;
  return why + positionText(error.position);
}

/** Whether an element of `html` has the class `name`, in a quoted attribute; CSS may name it too. */
const marks = (html: string, name: string) =>
  new RegExp(`<[^<]*\\sclass\\s*=\\s*(["'])[^"'<>]*\\b${name}\\b`).test(html);

/**
 * Renders the template in its worker, within its limits, with TRIAL and once more bare: a Liquid
 * error, a partial or a variable that does not exist stops the start, not the first report. A path
 * only longer content takes, such as a second section, is left to the render.
 */
async function tried(template: Template, name: string): Promise<void> {
  const { files, entry, fields, turnsSections } = template;
  for (const bare of [false, true]) {
    let html: string;
    try {
      const data = trialData(template, bare);
      html = await runTemplate({ files, entry, data, limits: TEMPLATE_LIMITS });
    } catch (error) {
      // anything else is a programmer error of the job, such as limits that cannot hold
      if (!(error instanceof TemplateError)) throw error;
      const at = shownAt(name, error.position?.file ?? entry);
      throw new TemplateFolderError(at, `A trial render failed: ${trialProblem(error, fields)}`);
    }
    // else its sections would be laid out for a page they do not print on
    if (bare || turnsSections !== true) continue;
    const missing = WAYS.map((way) => `ps-section-${way}`).find((marked) => !marks(html, marked));
    if (missing !== undefined) {
      throw new TemplateFolderError(
        shownAt(name, entry),
        `Its turnsSections is true, but it does not give a section with an orientation the class ${missing}, in quotes.`,
      );
    }
  }
}

/**
 * The built-in templates and the operator's from the folder `dir`, absolute or from the working
 * folder; only the built-in ones for "". Throws a TemplateFolderError for the first problem: a
 * folder that cannot be used, a template that is not well-formed or over a limit, or one with a
 * built-in one's name.
 */
export async function readTemplateFolder(dir: string): Promise<Catalogue> {
  const builtin = builtinTemplates();
  if (dir === "") return builtin;
  let root: string;
  try {
    root = await realpath(dir);
    if (!(await stat(root)).isDirectory()) throw new NotRegularFileError();
  } catch (error) {
    const why =
      error instanceof NotRegularFileError ? "It is not a folder." : unreadable(error, "folder");
    throw new TemplateFolderError("", why);
  }
  const own: Template[] = [];
  for (const name of await namesIn(root, TEMPLATE_FOLDER_LIMITS.templates, "", "templates")) {
    own.push(await templateIn(root, name, builtin));
  }
  return createCatalogue([...Object.values(builtin), ...own]);
}
