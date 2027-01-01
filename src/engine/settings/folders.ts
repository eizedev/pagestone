// The settings as every interface uses them: checked (check.ts), then with what the operator's
// folders hold: the own templates of templates.dir (templates/folder.ts), then the reports of
// reports.dir (reports/folder.ts), which may name them, and the design and the logo
// (operator-files.ts). A folder that cannot be read is a problem of the setting, as a wrong value
// is. A broken file is none: it is kept beside the others and stops only the requests that use it.
// A server reads the files again when they change (reloadFolders), which gives new settings:
// whoever holds the old ones goes on with them.
import { basename } from "node:path";
import type { BrandingError } from "../branding.ts";
import { readReportFolder } from "../reports/folder.ts";
import { builtinTemplates, ownTemplates } from "../templates/builtin.ts";
import { findDefault } from "../templates/catalogue.ts";
import { readTemplateFolder } from "../templates/folder.ts";
import { TemplateError } from "../templates/limits.ts";
import { brokenProblems, lastOf, OperatorFolderError, shownAt } from "../util/operator-folder.ts";
import { resolveSettings, type SettingsLayer, type SettingsProblem } from "./check.ts";
import { keptFiles, keptReports, keptTemplates, lastGoodDir } from "./last-good.ts";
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

/** The settings with what the operator's files hold in place of what they held before. */
const withFolders = (
  settings: Settings,
  templates: Pick<Settings["templates"], "catalogue" | "broken">,
  reports: Pick<Settings["reports"], "stored" | "broken">,
  { design, logo }: OperatorFiles,
): Settings =>
  Object.freeze({
    ...settings,
    design: Object.freeze({ ...settings.design, ...design }),
    logo,
    templates: Object.freeze({ ...settings.templates, ...templates }),
    reports: Object.freeze({ ...settings.reports, ...reports }),
  });

/**
 * The settings from the layers over the defaults, a later layer winning, with the folders of
 * templates.dir and reports.dir, the design and the logo read; or every problem of the layers, else
 * the one of the first folder that cannot be read, named by the setting. With `useLastGood`, as a
 * server starts, a broken template, report, design or logo prints in its last good state where
 * storage.dir has it (last-good.ts).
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
    const last = lastGood === undefined ? NO_LAST : keptFiles(lastGood, settings);
    const files = await readOperatorFiles(settings, last);
    return { settings: withFolders(settings, offered, read, files) };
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
function lastFiles(settings: Settings): LastFiles {
  const lastGood = lastGoodDir(settings);
  const { design, logo } = lastGood === undefined ? NO_LAST : keptFiles(lastGood, settings);
  return {
    design: async () => settings.design.value ?? (await design()),
    logo: async () => settings.logo.value ?? (await logo()),
  };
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
  const files = await readOperatorFiles(settings, lastFiles(settings));
  const again =
    [...offered.broken, ...read.broken].some(({ passing }) => passing) || mayPass(files);
  return { settings: withFolders(settings, offered, read, files), untouched, again };
}

/** A problem of one of the operator's files, with the code a request that needs it fails with. */
export interface OperatorProblem extends SettingsProblem {
  readonly code:
    | "template-broken"
    | "report-broken"
    | "template-unknown"
    | "design-broken"
    | BrandingError["code"];
}

/** Every problem of the operator's broken templates, then of the broken reports. */
export function folderProblems({ templates, reports }: Settings): readonly OperatorProblem[] {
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

/** What a problem of a single file ends with: whether the state before still prints. */
const since = (value: unknown, refused: string) =>
  value === undefined ? `${refused} until it is corrected.` : "Its last good state still prints.";

/** Every problem of the operator's design, then the one of the logo and of the default template. */
function singleProblems({ design, branding, logo, templates }: Settings): OperatorProblem[] {
  const problems: OperatorProblem[] = [];
  for (const { path, message } of design.error?.problems ?? []) {
    const source = `design.file, ${design.error?.file ?? ""}${path === "" ? "" : ` at ${path}`}`;
    const after = since(design.value, "No report prints");
    problems.push({ source, message: `${message} ${after}`, code: "design-broken" });
  }
  if (logo.error !== undefined) {
    const source = `branding.logo, ${shownAt(basename(branding.logo ?? ""))}`;
    const after = since(logo.value, "A cover without a logo of its own does not print");
    problems.push({ source, message: `${logo.error.message} ${after}`, code: logo.error.code });
  }
  const { catalogue = builtinTemplates(), broken, default: name } = templates;
  try {
    findDefault(catalogue, name, broken);
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error;
    const message = `${error.message} A request that names no template does not print until it is corrected.`;
    const code = error.code === "template-broken" ? error.code : "template-unknown";
    problems.push({ source: "templates.default", message, code });
  }
  return problems;
}

/** Every problem of the operator's files: of the folders, the design, the logo and the default template. */
export const operatorProblems = (settings: Settings): readonly OperatorProblem[] => [
  ...folderProblems(settings),
  ...singleProblems(settings),
];
