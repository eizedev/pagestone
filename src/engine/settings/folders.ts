// The settings as every interface uses them: checked (check.ts), then with what the operator's
// folders hold read once, before anything renders or serves: the own templates of templates.dir
// (templates/folder.ts), then the reports of reports.dir (reports/folder.ts), which may name them.
// A folder that cannot be used, or a template in it, is a problem of the setting, as a wrong value
// is. A broken report is none: it is kept beside the others (reports/folder.ts).
import { readReportFolder } from "../reports/folder.ts";
import { readTemplateFolder } from "../templates/folder.ts";
import { OperatorFolderError } from "../util/operator-folder.ts";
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
 * templates.dir and reports.dir read; or every problem of the layers, else those of the first
 * folder or template that cannot be used, named by the setting and the file.
 */
export async function loadSettings(
  layers: readonly SettingsLayer[],
): Promise<{ settings: Settings } | { problems: readonly SettingsProblem[] }> {
  const resolved = resolveSettings(layers);
  if (!("settings" in resolved)) return resolved;
  const { settings } = resolved;
  let setting = "templates.dir";
  try {
    const catalogue = await readTemplateFolder(settings.templates.dir);
    setting = "reports.dir";
    const read = await readReportFolder(settings.reports.dir, catalogue);
    const templates = Object.freeze({ ...settings.templates, catalogue });
    const reports = Object.freeze({ ...settings.reports, ...read });
    return { settings: Object.freeze({ ...settings, templates, reports }) };
  } catch (error) {
    return { problems: problemsOf(error, setting) };
  }
}
