// The settings as every interface uses them: checked (check.ts), then with what the operator's
// folders hold: the own templates of templates.dir (templates/folder.ts), then the reports of
// reports.dir (reports/folder.ts), which may name them. A folder that cannot be read is a problem of
// the setting, as a wrong value is. A broken template or report is none: it is kept beside the
// others and stops only the requests that use it. A server reads the folders again when they change
// (reloadFolders), which gives new settings: whoever holds the old ones goes on with them.
import { readReportFolder } from "../reports/folder.ts";
import { ownTemplates } from "../templates/builtin.ts";
import { readTemplateFolder } from "../templates/folder.ts";
import { brokenProblems, lastOf, OperatorFolderError } from "../util/operator-folder.ts";
import { resolveSettings, type SettingsLayer, type SettingsProblem } from "./check.ts";
import { keptReports, keptTemplates, lastGoodDir } from "./last-good.ts";
import type { Settings } from "./settings.ts";

/** What of a folder of `setting` cannot be used, as problems of the setting; else it throws on. */
function problemsOf(error: unknown, setting: string): readonly SettingsProblem[] {
  if (!(error instanceof OperatorFolderError)) throw error;
  const source = error.at === "" ? setting : `${setting}, ${error.at}`;
  return [{ source, message: error.message }];
}

/** The settings with what the folders hold in place of what they held before. */
const withFolders = (
  settings: Settings,
  templates: Pick<Settings["templates"], "catalogue" | "broken">,
  reports: Pick<Settings["reports"], "stored" | "broken">,
): Settings =>
  Object.freeze({
    ...settings,
    templates: Object.freeze({ ...settings.templates, ...templates }),
    reports: Object.freeze({ ...settings.reports, ...reports }),
  });

/**
 * The settings from the layers over the defaults, a later layer winning, with the folders of
 * templates.dir and reports.dir read; or every problem of the layers, else the one of the first
 * folder that cannot be read, named by the setting. With `useLastGood`, as a server starts, a broken
 * template or report prints in its last good state where storage.dir has it (last-good.ts).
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
    let offered = await readTemplateFolder(templates.dir);
    if (lastGood !== undefined && offered.broken.length > 0) {
      offered = await readTemplateFolder(templates.dir, await keptTemplates(lastGood, settings));
    }
    setting = "reports.dir";
    let read = await readReportFolder(reports.dir, offered);
    // a report that is fine may need its last state too: its template may be broken
    if (lastGood !== undefined && offered.broken.length + read.broken.length > 0) {
      const kept = await keptReports(lastGood, settings, offered);
      read = await readReportFolder(reports.dir, offered, kept);
    }
    return { settings: withFolders(settings, offered, read) };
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

/**
 * The settings with both folders read again. What is broken stays in its last good state; a folder
 * that cannot be read or is suddenly empty stays whole as it was, and `untouched` says why. With
 * `again`, a problem may be gone at the next try although no file changes.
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
      return readTemplateFolder(settings.templates.dir, last);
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
  const again = [...offered.broken, ...read.broken].some(({ passing }) => passing);
  return { settings: withFolders(settings, offered, read), untouched, again };
}

/** A problem of a broken template or report, with the code a request that uses it fails with. */
export interface FolderProblem extends SettingsProblem {
  readonly code: "template-broken" | "report-broken";
}

/** Every problem of the operator's broken templates, then of the broken reports. */
export function folderProblems({ templates, reports }: Settings): readonly FolderProblem[] {
  const own = ownTemplates(templates.catalogue ?? {});
  const { stored = {} } = reports;
  return [
    ...brokenProblems(
      templates.broken,
      "templates.dir",
      "templates",
      (entry) => lastOf(entry, own).length > 0,
    ).map((problem) => ({ ...problem, code: "template-broken" }) as const),
    ...brokenProblems(
      reports.broken,
      "reports.dir",
      "reports",
      (entry) => lastOf(entry, stored).length > 0,
    ).map((problem) => ({ ...problem, code: "report-broken" }) as const),
  ];
}
