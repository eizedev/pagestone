// Which template a command line names, for --template of render and validate and for the commands
// `template preview` and `template check`: a folder that is a template, by its path or as a name here,
// which no interface but the command line takes (docs/concepts/templates.md#try-a-folder), or else the
// name of one on offer.
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import {
  builtinTemplates,
  isTemplateFile,
  OperatorFolderError,
  readingOf,
  shownAt,
  withTemplateFolder,
  type Settings,
  type Template,
} from "../engine/index.ts";
import { shellWord } from "./name.ts";
import { fileError, usageError } from "./problems.ts";

/** The template a command line names. */
export interface ChosenTemplate {
  /** The settings with this template on offer. */
  readonly settings: Settings;
  readonly name: string;
  /** Its folder, absolute; undefined for a built-in one and for a name nothing has. */
  readonly folder?: string;
  /** Whether the folder was given by its name alone, and a template on offer has the same. */
  readonly wins?: boolean;
}

const realPath = (path: string): Promise<string> => realpath(path).catch(() => resolve(path));

/** Whether `given` is written as a path, which no name of a template is. */
const isPath = (given: string) => /[/\\]/.test(given) || given.startsWith(".");

/** Whether the folder `path` holds a file of a template; false for anything that is no folder. */
export const isTemplateFolder = async (path: string): Promise<boolean> =>
  (await readdir(path).catch(() => [])).some(isTemplateFile);

/** Throws unless the path `given` is a folder. */
async function checkFolder(given: string): Promise<void> {
  const found = await stat(given).catch(() => undefined);
  if (found === undefined) {
    throw fileError(
      "file-not-found",
      `The folder ${given} does not exist.`,
      "Give the path of a template's folder, or the name of a template.",
    );
  }
  if (found.isDirectory()) return;
  throw usageError(
    `${given} is a file, and a template is a folder.`,
    `Give the folder the file is in: ${shellWord(dirname(given)) ?? dirname(given)}`,
  );
}

/** Whether `settings` offer a template `name`, a broken one included. */
const isOffered = (name: string, { templates: { catalogue = {}, broken } }: Settings): boolean =>
  Object.hasOwn(catalogue, name) || broken.some((entry) => entry.name === name);

const isBuiltin = (name: string): boolean => Object.hasOwn(builtinTemplates(), name);

/** The template `name` on offer in `settings`, with its folder when it is one of templates.dir. */
function onOffer(name: string, settings: Settings): ChosenTemplate {
  const own = isOffered(name, settings) && !isBuiltin(name);
  return { settings, name, ...(own && { folder: join(resolve(settings.templates.dir), name) }) };
}

/**
 * The template of templates.dir whose folder `given` is, as a server with these `settings` has it, or
 * undefined for a folder elsewhere and for one no server takes.
 */
async function inTemplatesDir(
  given: string,
  settings: Settings,
): Promise<ChosenTemplate | undefined> {
  const { dir } = settings.templates;
  if (dir === "") return undefined;
  const root = await realPath(dir);
  const folder = resolve(given);
  // the folder itself may be a link in templates.dir, or lead to one there
  for (const at of [
    join(await realPath(dirname(folder)), basename(folder)),
    await realPath(folder),
  ]) {
    const name = basename(at);
    if (dirname(at) === root && isOffered(name, settings) && !isBuiltin(name)) {
      return { settings, name, folder };
    }
  }
  return undefined;
}

/** The template in the folder `given`, over those of `settings`. */
async function inFolder(given: string, settings: Settings): Promise<ChosenTemplate> {
  const { templates } = settings;
  const beside = { catalogue: templates.catalogue ?? builtinTemplates(), broken: templates.broken };
  const { name, catalogue, broken } = await withTemplateFolder(given, beside, readingOf(settings));
  // what is wrong with a template of templates.dir says nothing about the one read in its place
  const counts = (entry: (typeof broken)[number]) =>
    !beside.broken.includes(entry) ||
    (entry.name !== name &&
      (entry.name === undefined || catalogue[entry.name] === beside.catalogue[entry.name]));
  const offered = { ...templates, catalogue, broken: broken.filter(counts) };
  return { settings: { ...settings, templates: offered }, name, folder: resolve(given) };
}

/**
 * The template `given` names. A folder here that is a template wins over a template on offer under the
 * same name; one that holds none of a template's files does not count, unless it is given as a path.
 * Nor does one with the name of a built-in template, which no other may have. A folder of templates.dir is
 * the template on offer.
 */
export async function chosenTemplate(given: string, settings: Settings): Promise<ChosenTemplate> {
  if (isPath(given)) await checkFolder(given);
  else if (isBuiltin(given) || !(await isTemplateFolder(given))) return onOffer(given, settings);
  const own = await inTemplatesDir(given, settings);
  if (own !== undefined) return own;
  try {
    const chosen = await inFolder(given, settings);
    return { ...chosen, wins: !isPath(given) && isOffered(given, settings) };
  } catch (error) {
    if (!(error instanceof OperatorFolderError)) throw error;
    throw fileError("template-broken", `${given}: ${error.message}`);
  }
}

/** Where `chosen` comes from, in a line for the reader; undefined for a name nothing has. */
export function sourceLine({ name, folder }: ChosenTemplate): string | undefined {
  if (folder !== undefined) return `Template: ${folder}`;
  return isBuiltin(name) ? `Template: ${shownAt(name)}, built in` : undefined;
}

/** The template a command line names, found and right. */
export interface WholeTemplate extends ChosenTemplate {
  readonly template: Template;
}

/** `template` and those it extends but the built-in ones, the first first. */
function ownLayers(template: Template): Template[] {
  const layers: Template[] = [];
  for (let at: Template | undefined = template; at !== undefined; at = at.base) {
    if (!isBuiltin(at.name)) layers.push(at);
  }
  return layers;
}

/**
 * The names of the template and those it extends that `read`, the settings before it was chosen, do not
 * have: a server lacks them.
 */
export function newTo(
  { templates: { catalogue = {} } }: Settings,
  { template }: WholeTemplate,
): string[] {
  return ownLayers(template)
    .filter((at) => !Object.hasOwn(catalogue, at.name) || catalogue[at.name] !== at)
    .map(({ name }) => name);
}

/**
 * The folder of the template or of one it extends that `path` is or lies in, as its real path, or
 * undefined. Nothing but a template's own files may be written there: another one breaks it.
 */
export async function templateAround(
  path: string,
  { settings, folder, template }: WholeTemplate,
): Promise<string | undefined> {
  if (folder === undefined) return undefined;
  const at = await realPath(path);
  const { dir } = settings.templates;
  const places = [dirname(await realPath(folder)), ...(dir === "" ? [] : [await realPath(dir)])];
  // a layer may be a link to another folder: writing there breaks the template as well
  const folders = await Promise.all(
    ownLayers(template).flatMap(({ name }) => places.map((place) => realPath(join(place, name)))),
  );
  return folders.find((each) => at === each || at.startsWith(each + sep));
}
