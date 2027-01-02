// The last good state of the operator's templates, reports and fonts, kept in a folder of
// the server's own, so a file that is broken when the server starts again prints as it did before.
// Each folder of the operator has one of its own there (placeOf). It holds a folder `<name>/` for each
// template, with the folder of each template it is made of, a file `<name>.json` for each report, or each font file under its own name. What is kept is read as the operator's files are, with the same checks
// and limits: what a newer version refuses is not used. Every write goes to a hidden name first, which
// the readers leave out, and is renamed when whole.
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { BLOCK_LIMITS } from "../blocks/limits.ts";
import type { OperatorFont } from "../fonts/font-file.ts";
import { readFontFolder, type FontFolder, type OperatorFonts } from "../fonts/folder.ts";
import { readReportFolder } from "../reports/folder.ts";
import type { StoredReport, StoredReports } from "../reports/stored.ts";
import { ownTemplates } from "../templates/builtin.ts";
import type { Catalogue, Template } from "../templates/catalogue.ts";
import { readTemplateFolder, type OfferedTemplates } from "../templates/folder.ts";
import { logoError } from "../templates/look.ts";
import {
  brokenNamed,
  byName,
  isFolder,
  OperatorFolderError,
  type BrokenEntry,
} from "../util/operator-folder.ts";
import type { Settings } from "./settings.ts";

/** The folder in storage.dir that keeps the last good state; undefined without storage.dir. */
export const lastGoodDir = ({ storage }: Settings): string | undefined =>
  storage.dir === "" ? undefined : join(storage.dir, "last-good");

/**
 * The place in `dir` for the state of the operator's folder `of`, named by its path:
 * servers with other folders may share storage.dir, and one must not print or remove what another
 * one keeps.
 */
const placeOf = (dir: string, kind: "templates" | "reports" | "fonts", of: string): string =>
  join(dir, `${kind}-${createHash("sha256").update(of).digest("hex").slice(0, 16)}`);

const templatesIn = (dir: string, { templates }: Settings) =>
  placeOf(dir, "templates", templates.dir);
const fontsIn = (dir: string, { fonts }: Settings) => placeOf(dir, "fonts", fonts.dir);
const reportsIn = (dir: string, { reports }: Settings) => placeOf(dir, "reports", reports.dir);

/** What `read` gives, or undefined where nothing was kept yet or what was kept cannot be used. */
async function ifKept<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch (error) {
    // such as by the checks of a newer version
    if (error instanceof OperatorFolderError) return undefined;
    throw error;
  }
}

/**
 * The templates kept in `dir` of the folder templates.dir. Each is kept in a folder of its own with the
 * ones it extends, as they printed together, in `fonts`.
 */
export async function keptTemplates(
  dir: string,
  settings: Settings,
  fonts: FontFolder,
): Promise<Catalogue> {
  const kept = templatesIn(dir, settings);
  const limits = { ...BLOCK_LIMITS, ...settings.blockLimits };
  const found = new Map<string, Template>();
  for (const name of (await pathsIn(kept, false)).filter((entry) => !entry.startsWith("."))) {
    const read = await ifKept(() => readTemplateFolder(join(kept, name), { limits, fonts }));
    const template = read?.catalogue[name];
    if (template?.source !== undefined) found.set(name, template);
  }
  return byName(found);
}

/** The fonts kept in `dir` of the folder fonts.dir. */
export const keptFonts = async (dir: string, settings: Settings): Promise<OperatorFonts> =>
  settings.fonts.dir === ""
    ? {}
    : ((await ifKept(() => readFontFolder(fontsIn(dir, settings))))?.files ?? {});

/** The reports kept in `dir` of the folder reports.dir, those whose template is one of `templates`. */
export const keptReports = async (
  dir: string,
  settings: Settings,
  templates: OfferedTemplates,
): Promise<StoredReports> =>
  (await ifKept(() => readReportFolder(reportsIn(dir, settings), templates)))?.stored ?? {};

/** The system's codes for a rename to a folder that holds files. */
const TAKEN: ReadonlySet<string> = new Set(["ENOTEMPTY", "EEXIST"]);

/** Calls `write` with a hidden name beside `path`, then puts what it wrote in the place of `path`. */
async function replace(path: string, write: (part: string) => Promise<void>): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const part = join(dirname(path), `.${basename(path)}.${randomUUID()}`);
  try {
    await write(part);
    // a folder is not renamed over one that holds files
    await rm(path, { recursive: true, force: true });
    await rename(part, path).catch((error: unknown) => {
      // another server with the same folders was faster, with the same content
      if (!TAKEN.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
    });
  } finally {
    await rm(part, { recursive: true, force: true });
  }
}

/** Writes the folder of `template` and of each it extends into the folder `path`. */
const writeTemplate = (path: string, template: Template) =>
  replace(path, async (part) => {
    await mkdir(part, { mode: 0o700 });
    for (let at: Template | undefined = template; at !== undefined; at = at.base) {
      if (at.source === undefined) continue;
      const folder = join(part, at.name);
      await mkdir(folder, { mode: 0o700 });
      for (const [file, content] of Object.entries(at.source)) {
        await writeFile(join(folder, file), content, { mode: 0o600 });
      }
    }
  });

const writeReport = (path: string, { description }: StoredReport) =>
  replace(path, (part) => writeFile(part, JSON.stringify(description), { mode: 0o600 }));

const writeFont = (path: string, { content }: OperatorFont) =>
  replace(path, (part) => writeFile(part, content, { mode: 0o600 }));

/** The paths below `dir`, or none where it does not exist yet. */
async function pathsIn(dir: string, recursive: boolean): Promise<string[]> {
  try {
    return await readdir(dir, { recursive });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Keeps the last good state in the folder `dir`, writing only what changed since it last did. */
export class LastGood {
  readonly #dir: string;
  readonly #written = new Map<string, object>();

  constructor(dir: string) {
    this.#dir = dir;
  }

  /**
   * Keeps what `settings` offer, and removes what is in the operator's folders no more, once they hold
   * files (#prune).
   */
  async keep(settings: Settings): Promise<void> {
    const { templates, reports } = settings;
    await this.#keepFonts(settings);
    if (templates.dir !== "") {
      const own = ownTemplates(templates.catalogue ?? {});
      const dir = templatesIn(this.#dir, settings);
      const pathOf = (name: string) => join(dir, name);
      const whole = Object.entries(own).filter(([, { look }]) => logoError(look) === undefined);
      await this.#write(Object.fromEntries(whole), pathOf, writeTemplate);
      const names = (await pathsIn(dir, false)).filter((name) => !name.startsWith("."));
      await this.#prune(names, pathOf, own, templates.broken);
    }
    if (reports.dir !== "") {
      const { stored = {} } = reports;
      const dir = reportsIn(this.#dir, settings);
      const pathOf = (name: string) => join(dir, `${name}.json`);
      await this.#write(stored, pathOf, writeReport);
      const names = (await pathsIn(dir, true))
        .filter((file) => file.endsWith(".json"))
        .map((file) => file.slice(0, -".json".length).replaceAll(sep, "/"));
      await this.#prune(names, pathOf, stored, reports.broken);
    }
  }

  async #keepFonts(settings: Settings): Promise<void> {
    const { dir: folder, files = {}, broken } = settings.fonts;
    if (folder === "") return;
    const dir = fontsIn(this.#dir, settings);
    const pathOf = (name: string) => join(dir, name);
    await this.#write(files, pathOf, writeFont);
    const names = (await pathsIn(dir, false)).filter((name) => !name.startsWith("."));
    await this.#prune(names, pathOf, files, broken);
  }

  async #write<T extends object>(
    now: Readonly<Record<string, T>>,
    pathOf: (name: string) => string,
    write: (path: string, entry: T) => Promise<void>,
  ): Promise<void> {
    for (const [name, entry] of Object.entries(now)) {
      const path = pathOf(name);
      if (this.#written.get(path) === entry) continue;
      await write(path, entry);
      this.#written.set(path, entry);
    }
  }

  /**
   * Removes the kept `names` the operator's folder has no more. A broken one may still need its
   * kept state, and a folder with nothing in it, or that cannot be read, may only be not mounted.
   */
  async #prune(
    names: readonly string[],
    pathOf: (name: string) => string,
    now: Readonly<Record<string, unknown>>,
    broken: readonly BrokenEntry[],
  ): Promise<void> {
    if (Object.keys(now).length + broken.length === 0 || broken.some(isFolder)) return;
    for (const name of names) {
      if (Object.hasOwn(now, name) || brokenNamed(broken, name) !== undefined) continue;
      await rm(pathOf(name), { recursive: true, force: true });
      this.#written.delete(pathOf(name));
    }
  }
}
