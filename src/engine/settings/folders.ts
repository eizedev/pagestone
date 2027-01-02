// The settings as every interface uses them: checked (check.ts), then with what the operator's
// folders hold: the own templates of templates.dir (templates/folder.ts), then the reports of
// reports.dir (reports/folder.ts), which may name them, then the fonts of fonts.dir
// (fonts/folder.ts), the design, which may name those, and the logo (operator-files.ts). A folder
// that cannot be read is a problem of the setting, as a wrong value is; for a server, fonts.dir is not:
// most reports need none of it. A broken file is none either: it is kept beside the others and stops
// only the requests that use it.
// A server reads the files again when they change (reloadFolders), which gives new settings:
// whoever holds the old ones goes on with them.
import { BLOCK_LIMITS } from "../blocks/limits.ts";
import {
  readFontFolder,
  readFontFolderOrLast,
  type FontFolder,
  type OperatorFonts,
} from "../fonts/folder.ts";
import { familiesOf } from "../fonts/in-use.ts";
import { readReportFolder } from "../reports/folder.ts";
import { ownTemplates } from "../templates/builtin.ts";
import { readTemplateFolder } from "../templates/folder.ts";
import {
  brokenBy,
  brokenNamed,
  byName,
  isFolder,
  OperatorFolderError,
  shownAt,
} from "../util/operator-folder.ts";
import { resolveSettings, type SettingsLayer, type SettingsProblem } from "./check.ts";
import { keptFiles, keptFonts, keptReports, keptTemplates, lastGoodDir } from "./last-good.ts";
import {
  mayPass,
  NO_LAST,
  readOperatorFiles,
  type LastFiles,
  type OperatorFiles,
} from "./operator-files.ts";
import type { Settings } from "./settings.ts";

/** What of a folder of `setting` cannot be used, as problems of the setting; else it throws on. */
function problemsOf(error: unknown, setting: string): readonly SettingsProblem[] {
  if (!(error instanceof OperatorFolderError)) throw error;
  const source = error.at === "" ? setting : `${setting}, ${error.at}`;
  return [{ source, message: error.message }];
}

/**
 * The fonts of `now`, and of those before, `last`, each family the folder has no more while the
 * design that names it still prints in its last good state: that state needs its font.
 */
function withNeeded(now: FontFolder, last: OperatorFonts, { design }: OperatorFiles): FontFolder {
  if (design.error === undefined || design.value === undefined) return now;
  const own = familiesOf(now.files);
  const gone = Object.entries(last).filter(([, { family }]) => !own.has(family.toLowerCase()));
  const lost = gone
    .filter(([name]) => brokenNamed(now.broken, name) === undefined)
    .map(([name]) => brokenBy(new OperatorFolderError(shownAt(name), "The file is gone."), name));
  return {
    files: byName(new Map([...gone, ...Object.entries(now.files)])),
    broken: [...now.broken, ...lost],
  };
}

/** How the templates of `settings` are read. */
export const readingOf = ({ templates, blockLimits }: Settings) => ({
  defaultTemplate: templates.default,
  limits: { ...BLOCK_LIMITS, ...blockLimits },
});

/** The settings with what the operator's files hold in place of what they held before. */
const withFolders = (
  settings: Settings,
  templates: Pick<Settings["templates"], "catalogue" | "broken">,
  reports: Pick<Settings["reports"], "stored" | "broken">,
  fonts: Pick<Settings["fonts"], "files" | "broken">,
  { design, logo }: OperatorFiles,
): Settings =>
  Object.freeze({
    ...settings,
    design: Object.freeze({ ...settings.design, ...design }),
    fonts: Object.freeze({ ...settings.fonts, ...fonts }),
    logo,
    templates: Object.freeze({ ...settings.templates, ...templates }),
    reports: Object.freeze({ ...settings.reports, ...reports }),
  });

/**
 * The settings from the layers over the defaults, a later layer winning, with the folders of
 * templates.dir, reports.dir and fonts.dir, the design and the logo read; or every problem of the
 * layers, else the one of the first folder that cannot be read, named by the setting. With
 * `useLastGood`, as a server starts, a broken template, report, font, design or logo prints in its
 * last good state where storage.dir has it (last-good.ts), and a fonts.dir that cannot be read is one
 * more broken entry.
 */
export async function loadSettings(
  layers: readonly SettingsLayer[],
  { useLastGood = false }: { useLastGood?: boolean } = {},
): Promise<{ settings: Settings } | { problems: readonly SettingsProblem[] }> {
  const resolved = resolveSettings(layers);
  if (!("settings" in resolved)) return resolved;
  const { settings } = resolved;
  const { templates, reports } = settings;
  const lastGood = useLastGood ? lastGoodDir(settings) : undefined;
  let setting = "templates.dir";
  try {
    const reading = readingOf(settings);
    let offered = await readTemplateFolder(templates.dir, reading);
    if (lastGood !== undefined && offered.broken.length > 0) {
      const last = await keptTemplates(lastGood, settings);
      offered = await readTemplateFolder(templates.dir, { ...reading, last });
    }
    setting = "reports.dir";
    let read = await readReportFolder(reports.dir, offered);
    // a report that is fine may need its last state too: its template may be broken
    if (lastGood !== undefined && offered.broken.length + read.broken.length > 0) {
      const kept = await keptReports(lastGood, settings, offered);
      read = await readReportFolder(reports.dir, offered, kept);
    }
    setting = "fonts.dir";
    const keptOwn = lastGood === undefined ? {} : await keptFonts(lastGood, settings);
    const readFonts = useLastGood ? readFontFolderOrLast : readFontFolder;
    const fonts = await readFonts(settings.fonts.dir, keptOwn);
    const last = lastGood === undefined ? NO_LAST : keptFiles(lastGood, settings, keptOwn);
    const files = await readOperatorFiles(settings, fonts, last);
    const own = withNeeded(fonts, keptOwn, files);
    return { settings: withFolders(settings, offered, read, own, files) };
  } catch (error) {
    return { problems: problemsOf(error, setting) };
  }
}

/** Why a folder was left as it was, and what the operator can do where there is a way. */
interface Untouched extends SettingsProblem {
  readonly hint?: string;
}

const EMPTY_HINT = "If it is meant to be empty, restart the server.";

/**
 * What `read` finds in the folder of `setting`; or `before`, with the reason added to `untouched`,
 * when the folder cannot be read, or is empty (`count`) and was not: a folder that is not mounted
 * looks like that, and one mistake must not take everything away.
 */
async function orBefore<T>(
  { setting, before, count }: { setting: string; before: T; count: (folder: T) => number },
  untouched: Untouched[],
  read: () => Promise<T>,
): Promise<T> {
  try {
    const now = await read();
    if (count(now) > 0 || count(before) === 0) return now;
    untouched.push({ source: setting, message: "The folder is empty.", hint: EMPTY_HINT });
  } catch (error) {
    untouched.push(...problemsOf(error, setting));
  }
  return before;
}

/**
 * What a folder held before, `held`; or what storage.dir `kept` of it when it held nothing: a folder
 * that was not mounted at the start may be back.
 */
async function lastState<T extends object>(
  settings: Settings,
  held: { own: object; all: T },
  kept: (dir: string) => Promise<T>,
): Promise<T> {
  const lastGood = lastGoodDir(settings);
  return lastGood === undefined || Object.keys(held.own).length > 0 ? held.all : kept(lastGood);
}

/** What the design and the logo were before, or what storage.dir kept of one that held nothing. */
function lastFiles(settings: Settings, fonts: OperatorFonts): LastFiles {
  const lastGood = lastGoodDir(settings);
  const { design, logo } = lastGood === undefined ? NO_LAST : keptFiles(lastGood, settings, fonts);
  return {
    design: async () => settings.design.value ?? (await design()),
    logo: async () => settings.logo.value ?? (await logo()),
  };
}

/**
 * The fonts read again, as reloadFolders reads each folder, and their state before. A folder that
 * could not be read since the start stays a broken entry until it holds fonts.
 */
async function reloadFonts(
  settings: Settings,
  untouched: Untouched[],
): Promise<{ fonts: FontFolder; last: OperatorFonts }> {
  const { files: held = {}, broken: brokenFonts } = settings.fonts;
  const last = await lastState(settings, { own: held, all: held }, (dir) =>
    keptFonts(dir, settings),
  );
  const fonts = await orBefore<FontFolder>(
    {
      setting: "fonts.dir",
      before: { files: held, broken: brokenFonts },
      count: ({ files, broken }) =>
        Object.keys(files).length + broken.filter((entry) => !isFolder(entry)).length,
    },
    untouched,
    () =>
      brokenFonts.some(isFolder)
        ? readFontFolderOrLast(settings.fonts.dir, last)
        : readFontFolder(settings.fonts.dir, last),
  );
  return { fonts, last };
}

/**
 * The settings with the operator's files read again. What is broken stays in its last good state; a
 * folder that cannot be read or is suddenly empty stays whole as it was, and `untouched` says why.
 * With `again`, a problem may be gone at the next try although no file changes.
 */
export async function reloadFolders(settings: Settings): Promise<{
  settings: Settings;
  untouched: readonly Untouched[];
  again: boolean;
}> {
  const { catalogue = {}, broken } = settings.templates;
  const { stored = {}, broken: brokenReports } = settings.reports;
  const untouched: Untouched[] = [];
  const offered = await orBefore(
    {
      setting: "templates.dir",
      before: { catalogue, broken },
      count: (folder) => Object.keys(ownTemplates(folder.catalogue)).length + folder.broken.length,
    },
    untouched,
    async () => {
      const held = { own: ownTemplates(catalogue), all: catalogue };
      const last = await lastState(settings, held, (dir) => keptTemplates(dir, settings));
      return readTemplateFolder(settings.templates.dir, { ...readingOf(settings), last });
    },
  );
  const read = await orBefore(
    {
      setting: "reports.dir",
      before: { stored, broken: brokenReports },
      count: (folder) => Object.keys(folder.stored).length + folder.broken.length,
    },
    untouched,
    async () => {
      const held = { own: stored, all: stored };
      const last = await lastState(settings, held, (dir) => keptReports(dir, settings, offered));
      return readReportFolder(settings.reports.dir, offered, last);
    },
  );
  const { fonts, last } = await reloadFonts(settings, untouched);
  const files = await readOperatorFiles(settings, fonts, lastFiles(settings, last));
  const own = withNeeded(fonts, last, files);
  const again =
    [...offered.broken, ...read.broken, ...fonts.broken].some(({ passing }) => passing) ||
    mayPass(files);
  return { settings: withFolders(settings, offered, read, own, files), untouched, again };
}
