// The operator's own templates, from the folder the setting templates.dir names
// (docs/concepts/templates.md#your-own-templates). Each folder in it is one template, named after the
// folder (own.ts). Everything is read once, when an interface reads its settings, and again when a
// server sees a change; a render reads no file. A template that cannot be used is kept as a broken one,
// with its problems, and the others are read all the same; one that extends it is broken with it. A
// problem names the template and the file, relative to the folder, never a file's content.
import { basename, dirname, join } from "node:path";
import { lstat, realpath } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { BLOCK_LIMITS } from "../blocks/limits.ts";
import type { FontFolder } from "../fonts/folder.ts";
import {
  brokenNamed,
  byName,
  inside,
  knownFirst,
  namesIn,
  openFolder,
  OperatorFolderError,
  overMost,
  shownAt,
  type BrokenEntry,
  type OperatorFolder,
} from "../util/operator-folder.ts";
import { builtinTemplates, DEFAULT_TEMPLATE, ownTemplates } from "./builtin.ts";
import { reasonOf, type Catalogue, type Template } from "./catalogue.ts";
import { MANIFEST } from "./manifest.ts";
import {
  brokenTemplate,
  isTemplateFile,
  TEMPLATE_FOLDER_LIMITS,
  TemplateFolderError,
  settleAlone,
  templateFiles,
  type TemplateFiles,
} from "./folder-files.ts";
import { logoError } from "./look.ts";
import { checkFonts, checkOver, templateOver } from "./own.ts";
import type { PictureLimits } from "./pictures.ts";

export { TEMPLATE_FOLDER_LIMITS } from "./folder-files.ts";

/** The most templates one builds on, one over the other. */
const MOST_STEPS = 5;

/** An entry of templates.dir that is a template: its folder, and the names of the files in it. */
interface Found {
  readonly folder: string;
  /** What the links of its files stay in: templates.dir, or the template's folder for one named by its path. */
  readonly within: OperatorFolder;
  readonly names: readonly string[];
}

/**
 * The template's folder `name` of `root`, or undefined for an entry that is no template: a file, or
 * a folder with none of a template's files, such as `lost+found`. One that was a template before
 * (`known`) stays one: it is half copied, or lacks its files by mistake.
 */
async function foundIn(
  root: OperatorFolder,
  name: string,
  known: boolean,
  alone: boolean,
): Promise<Found | undefined> {
  const at = shownAt(name);
  const path = join(root.root, name);
  const { real: folder, folder: isFolder } = await inside(root, path, at, "folder");
  if (!isFolder) return undefined;
  if (alone && (await lstat(path)).isSymbolicLink()) {
    const message =
      "It is a link, and a template beside a folder given by its path must be a folder itself.";
    throw new OperatorFolderError(at, message);
  }
  const names = await namesIn(folder, at);
  const within = alone ? { root: folder, setting: "the template's folder" } : root;
  return names.some(isTemplateFile) || known ? { folder, within, names } : undefined;
}

/** The templates requests may pick, by name, and the operator's that cannot be used. */
export interface OfferedTemplates {
  readonly catalogue: Catalogue;
  readonly broken: readonly BrokenEntry[];
}

export interface TemplateReading {
  /** The templates before: a broken one stays as it was there. */
  readonly last?: Catalogue;
  /** The setting templates.default, whose look lies under that of every other template. */
  readonly defaultTemplate?: string;
  /** The limits of each picture, as the renders have them. Default BLOCK_LIMITS. */
  readonly limits?: PictureLimits;
  /** The operator's fonts, which a design may name beside the bundled ones. Default none. */
  readonly fonts?: FontFolder;
}

/** What a template whose logo cannot be used still does, as its problem says it. */
const WITHOUT_LOGO = "Only a cover, a header or a footer that shows it does not print.";

const atManifest = (name: string, message: string, passing = false) =>
  new OperatorFolderError(shownAt(name, MANIFEST), message, passing);

/** Why the design of `template` does not print over the one of `under`, or undefined. */
function problemOver(template: Template, under: Template): TemplateFolderError | undefined {
  try {
    checkOver(template, under);
    return undefined;
  } catch (error) {
    if (error instanceof TemplateFolderError) return error;
    throw error;
  }
}

/** The template `known` of before, when `files` over the template `below` still make the same one. */
const unchanged = (
  known: Template | undefined,
  files: TemplateFiles,
  below: Template | undefined,
): Template | undefined =>
  known !== undefined &&
  !files.problems.any &&
  known.base === below &&
  // a logo that could not be read, and is gone now, leaves the same files
  isDeepStrictEqual(known.look?.logo, files.logo ?? below?.look?.logo) &&
  isDeepStrictEqual(known.source, files.source)
    ? known
    : undefined;

/** Reads templates with those they extend, each once. */
class Reader {
  readonly own = new Map<string, Template>();
  readonly broken: BrokenEntry[] = [];
  readonly #root: OperatorFolder;
  readonly #last: Catalogue;
  readonly #limits: PictureLimits;
  readonly #fonts: FontFolder;
  /** Where a template this folder does not have is looked for. */
  readonly #beside: OfferedTemplates;
  /** Whether each template's links stay in its own folder. */
  readonly #alone: boolean;
  readonly #done = new Set<string>();

  constructor(
    root: OperatorFolder,
    beside: OfferedTemplates,
    reading: TemplateReading,
    alone = false,
  ) {
    const { last, limits, fonts } = reading;
    this.#root = root;
    this.#beside = beside;
    this.#alone = alone;
    this.#last = ownTemplates(last ?? {});
    this.#limits = limits ?? BLOCK_LIMITS;
    this.#fonts = fonts ?? { files: {}, broken: [] };
  }

  #known(name: string): Template | undefined {
    return Object.hasOwn(this.#last, name) ? this.#last[name] : undefined;
  }

  find(name: string): Promise<Found | undefined> {
    return foundIn(this.#root, name, this.#known(name) !== undefined, this.#alone);
  }

  /** The folder of a base. One beside a folder named by its path that cannot be used is a broken one. */
  async #findBase(name: string): Promise<Found | undefined> {
    try {
      return await this.find(name);
    } catch (error) {
      const linked =
        this.#alone && (await lstat(join(this.#root.root, name)).catch(() => undefined));
      if (linked) this.fail(name, error);
      return undefined;
    }
  }

  /** Keeps `error` as the problem of the template `name`, which prints as it did before, if it did. */
  fail(name: string, error: unknown): void {
    const entry = brokenTemplate(error, name);
    // one that only lacked its logo until now
    const at = this.broken.findIndex((each) => each.name === name);
    const [before] = at === -1 ? [] : this.broken.splice(at, 1);
    const others = before?.problems.map((each) => ({ file: before.file, ...each })) ?? [];
    this.broken.push({ ...entry, problems: [...entry.problems, ...others] });
    const known = this.#known(name);
    if (known === undefined) this.own.delete(name);
    else this.own.set(name, known);
  }

  /**
   * Keeps the template `name`, whose logo cannot be used: as it did before, with the logo it had then, or
   * else without one.
   */
  #keepWithoutLogo(name: string, template: Template, error: TemplateFolderError): void {
    const known = this.#known(name);
    if (known !== undefined && logoError(known.look) === undefined) this.fail(name, error);
    else {
      this.own.set(name, template);
      this.broken.push({ ...brokenTemplate(error, name), partly: WITHOUT_LOGO });
    }
  }

  /** Reads the template `name`, `found` in the folder; `under` are those that extend it. */
  async read(name: string, found: Found, under: readonly string[] = []): Promise<void> {
    if (this.#done.has(name)) return;
    this.#done.add(name);
    try {
      if (Object.hasOwn(builtinTemplates(), name)) {
        const message = "A built-in template has this name: give the folder another.";
        throw new OperatorFolderError(shownAt(name), message);
      }
      const files = await templateFiles({ name, ...found }, this.#limits, this.#fonts);
      const { extends: wanted, entry } = files.manifest;
      // an entry without extends is a whole layout of its own, with nothing below it
      const base = wanted ?? (entry === undefined ? DEFAULT_TEMPLATE : undefined);
      const below =
        base === undefined
          ? undefined
          : await files.problems.catch(() => this.#base(base, [...under, name]));
      // what the template prints over is not known: the rest cannot be checked
      if (base !== undefined && below === undefined) {
        settleAlone(files.source, this.#fonts, files.problems);
      }
      const same = unchanged(this.#known(name), files, below);
      if (same !== undefined) checkFonts(files, below, this.#fonts);
      const template = same ?? (await templateOver(name, files, below, this.#fonts));
      const { problems } = files;
      if (problems.ofLogo.length === 0) this.own.set(name, template);
      else this.#keepWithoutLogo(name, template, problems.error());
    } catch (error) {
      this.fail(name, error);
    }
  }

  /** The template `name` that the last of `under` extends, in its last good state where it is broken. */
  async #base(name: string, under: readonly string[]): Promise<Template> {
    const from = under.at(-1) ?? "";
    const shown = shownAt(name);
    if (under.includes(name)) {
      const circle = [...under.slice(under.indexOf(name)), name].map((each) => shownAt(each));
      throw atManifest(from, `Its extends goes in a circle: ${circle.join(", ")}.`);
    }
    const builtin = builtinTemplates();
    let base = Object.hasOwn(builtin, name) ? builtin[name] : undefined;
    let broken: readonly BrokenEntry[] = [];
    if (base === undefined) {
      // no path, and none that is known to be broken already, such as one over the folder's most
      const given = /[/\\]|^\.|^$/.test(name) || brokenNamed(this.broken, name) !== undefined;
      const found = given ? undefined : await this.#findBase(name);
      if (found !== undefined) await this.read(name, found, under);
      base = this.own.get(name);
      broken = this.broken;
      if (base === undefined && found === undefined && brokenNamed(broken, name) === undefined) {
        const { catalogue } = this.#beside;
        base = Object.hasOwn(catalogue, name) ? catalogue[name] : undefined;
        broken = this.#beside.broken;
      }
    }
    if (base === undefined) {
      const entry = brokenNamed(broken, name);
      if (entry === undefined) {
        const names = [...new Set([...Object.keys(this.#beside.catalogue), ...this.own.keys()])];
        throw atManifest(
          from,
          `It extends ${shown}, which does not exist. Use a template of the same folder or one of: ${names.join(", ")}.`,
        );
      }
      const why = `It extends ${shown}, which is broken, ${reasonOf(entry)}`;
      throw atManifest(from, why, entry.passing);
    }
    let steps = 1;
    for (let at = base.base; at !== undefined; at = at.base) steps += 1;
    if (steps > MOST_STEPS) {
      throw atManifest(
        from,
        `It builds on ${String(steps)} templates, one over the other: the most are ${String(MOST_STEPS)}.`,
      );
    }
    return base;
  }

  /**
   * Those whose design does not print over the one of the template `under` are broken. One that did in
   * its state before prints in that.
   */
  checkOver(under: Template | undefined): void {
    if (under === undefined) return;
    for (const [name, template] of this.own) {
      if (template === under) continue;
      const error = problemOver(template, under);
      if (error === undefined) continue;
      const known = this.#known(name);
      this.fail(name, error);
      if (known !== undefined && problemOver(known, under) !== undefined) this.own.delete(name);
    }
  }

  /** The templates read, beside the others. */
  offered(): OfferedTemplates {
    const all = { ...this.#beside.catalogue, ...byName(this.own) };
    const catalogue = Object.freeze(
      Object.assign(Object.create(null) as Record<string, Template>, all),
    );
    return { catalogue, broken: Object.freeze([...this.broken, ...this.#beside.broken]) };
  }
}

/**
 * The built-in templates and the operator's from the folder `dir`, absolute or from the working
 * folder, with the broken ones beside them; only the built-in ones for "". A broken template is one
 * that is not well-formed or over a limit, has a built-in one's name, or extends a broken one. An entry
 * that is no template is left out. A broken one that was in `last` stays as it was, and an unchanged
 * one is the same object. Throws an OperatorFolderError only for a `dir` that cannot be read.
 */
export async function readTemplateFolder(
  dir: string,
  reading: TemplateReading = {},
): Promise<OfferedTemplates> {
  const builtin = { catalogue: builtinTemplates(), broken: [] };
  if (dir === "") return builtin;
  const root = await openFolder(dir, "templates.dir");
  const reader = new Reader(root, builtin, reading);
  const { templates: most } = TEMPLATE_FOLDER_LIMITS;
  const last = ownTemplates(reading.last ?? {});
  const taken: [name: string, found: Found][] = [];
  for (const name of knownFirst(await namesIn(root.root, ""), last, (each) => each)) {
    try {
      const found = await reader.find(name);
      if (found === undefined) continue;
      if (taken.length < most) taken.push([name, found]);
      else reader.broken.push(overMost(shownAt(name), name, most, "templates"));
    } catch (error) {
      reader.fail(name, error);
    }
  }
  for (const [name, found] of taken) await reader.read(name, found);
  reader.checkOver(reader.own.get(reading.defaultTemplate ?? DEFAULT_TEMPLATE));
  return reader.offered();
}

/**
 * The templates `beside` with the one in the folder `path`, which a command names by its path, and its
 * name. A template it extends is looked for in the folders beside it first. Each of them is read alone:
 * what lies beside it is not the operator's choice, so no link of its files leads out of it.
 */
export async function withTemplateFolder(
  path: string,
  beside: OfferedTemplates,
  reading: Omit<TemplateReading, "last"> = {},
): Promise<OfferedTemplates & { readonly name: string }> {
  const real = await realpath(path).catch(() => path);
  const name = basename(real);
  const root = await openFolder(dirname(real), "the template's folder");
  const reader = new Reader(root, beside, reading, true);
  const found = await reader.find(name);
  if (found === undefined) {
    throw new OperatorFolderError(shownAt(name), "The folder holds none of a template's files.");
  }
  await reader.read(name, found);
  const { catalogue } = beside;
  const under = reading.defaultTemplate ?? DEFAULT_TEMPLATE;
  reader.checkOver(Object.hasOwn(catalogue, under) ? catalogue[under] : undefined);
  const offered = reader.offered();
  if (reader.own.has(name)) return { ...offered, name };
  // one of templates.dir with the same name is not the one that was named
  const others = Object.entries(offered.catalogue).filter(([each]) => each !== name);
  return { ...offered, catalogue: Object.fromEntries(others), name };
}
