// The settings as every interface uses them: checked (check.ts), then with what the operator's
// folders hold read once, before anything renders or serves: the own templates of templates.dir
// (templates/folder.ts), then the reports of reports.dir (reports/folder.ts), which may name them.
// A folder that cannot be read is a problem of the setting, as a wrong value is. A broken template or
// report is none: it is kept beside the others and stops only the requests that use it.
import { readReportFolder } from "../reports/folder.ts";
import { readTemplateFolder } from "../templates/folder.ts";
import { brokenProblems, OperatorFolderError } from "../util/operator-folder.ts";
import { resolveSettings, type SettingsLayer, type SettingsProblem } from "./check.ts";
import type { Settings } from "./settings.ts";

/** What of a folder of `setting` cannot be used, as problems of the setting; else it throws on. */
function problemsOf(error: unknown, setting: string): readonly SettingsProblem[] {
  if (!(error instanceof OperatorFolderError)) throw error;
  const source = error.at === "" ? setting : `${setting}, ${error.at}`;
  return [{ source, message: error.message }];
}

/**
 * The settings from the layers over the defaults, a later layer winning, with the folders of
 * templates.dir and reports.dir read; or every problem of the layers, else the one of the first
 * folder that cannot be read, named by the setting.
 */
export async function loadSettings(
  layers: readonly SettingsLayer[],
): Promise<{ settings: Settings } | { problems: readonly SettingsProblem[] }> {
  const resolved = resolveSettings(layers);
  if (!("settings" in resolved)) return resolved;
  const { settings } = resolved;
  let setting = "templates.dir";
  try {
    const offered = await readTemplateFolder(settings.templates.dir);
    setting = "reports.dir";
    const read = await readReportFolder(settings.reports.dir, offered);
    const templates = Object.freeze({ ...settings.templates, ...offered });
    const reports = Object.freeze({ ...settings.reports, ...read });
    return { settings: Object.freeze({ ...settings, templates, reports }) };
  } catch (error) {
    return { problems: problemsOf(error, setting) };
  }
}

/** A problem of a broken template or report, with the code a request that uses it fails with. */
export interface FolderProblem extends SettingsProblem {
  readonly code: "template-broken" | "report-broken";
}

/** Every problem of the operator's broken templates, then of the broken reports. */
export function folderProblems({ templates, reports }: Settings): readonly FolderProblem[] {
  return [
    ...brokenProblems(templates.broken, "templates.dir", "templates").map(
      (problem) => ({ ...problem, code: "template-broken" }) as const,
    ),
    ...brokenProblems(reports.broken, "reports.dir", "reports").map(
      (problem) => ({ ...problem, code: "report-broken" }) as const,
    ),
  ];
}
