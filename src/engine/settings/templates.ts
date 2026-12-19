// The settings as every interface uses them: checked (check.ts), then with the operator's own
// templates read from templates.dir (templates/folder.ts), once, before anything renders or serves.
// A folder or a template that cannot be used is a problem of the setting, as a wrong value is.
import { readTemplateFolder, TemplateFolderError } from "../templates/folder.ts";
import { resolveSettings, type SettingsLayer, type SettingsProblem } from "./check.ts";
import type { Settings } from "./settings.ts";

/**
 * The settings from the layers over the defaults, a later layer winning, with the templates of
 * templates.dir read; or every problem of the layers, else the first problem of the folder, named
 * `templates.dir` and the template's folder or file in it.
 */
export async function loadSettings(
  layers: readonly SettingsLayer[],
): Promise<{ settings: Settings } | { problems: readonly SettingsProblem[] }> {
  const resolved = resolveSettings(layers);
  if (!("settings" in resolved)) return resolved;
  const { settings } = resolved;
  try {
    const catalogue = await readTemplateFolder(settings.templates.dir);
    const templates = Object.freeze({ ...settings.templates, catalogue });
    return { settings: Object.freeze({ ...settings, templates }) };
  } catch (error) {
    if (!(error instanceof TemplateFolderError)) throw error;
    const source = error.at === "" ? "templates.dir" : `templates.dir, ${error.at}`;
    return { problems: [{ source, message: error.message }] };
  }
}
