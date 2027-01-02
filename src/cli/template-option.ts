// The option --template of render and validate: the name of a template, or the folder of one by its
// path, which no interface but the command line takes (docs/concepts/templates.md#try-a-folder).
import { stat } from "node:fs/promises";
import {
  builtinTemplates,
  OperatorFolderError,
  readingOf,
  withTemplateFolder,
  type Settings,
} from "../engine/index.ts";
import { fileError } from "./problems.ts";

/** Whether `given` is written as a path, which no name of a template is. */
const isPath = (given: string) => /[/\\]/.test(given) || given.startsWith(".");

const isFolder = async (path: string) =>
  (await stat(path).catch(() => undefined))?.isDirectory() === true;

/** The `settings` with the template `given` among theirs, and its name; a name of theirs wins. */
export async function withTemplate(
  given: string | undefined,
  settings: Settings,
): Promise<{ readonly settings: Settings; readonly template: string | undefined }> {
  const { templates } = settings;
  const { catalogue = builtinTemplates(), broken } = templates;
  const known = given !== undefined && Object.hasOwn(catalogue, given);
  if (given === undefined || known || !(isPath(given) || (await isFolder(given)))) {
    return { settings, template: given };
  }
  if (!(await isFolder(given))) {
    throw fileError(
      "file-not-found",
      `The folder ${given} of --template does not exist.`,
      "Give the path of a template's folder, or the name of a template.",
    );
  }
  try {
    const { name, ...offered } = await withTemplateFolder(
      given,
      { catalogue, broken },
      readingOf(settings),
    );
    return { settings: { ...settings, templates: { ...templates, ...offered } }, template: name };
  } catch (error) {
    if (!(error instanceof OperatorFolderError)) throw error;
    throw fileError("template-broken", `${given}: ${error.message}`);
  }
}
