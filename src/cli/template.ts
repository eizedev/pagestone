// The commands `template new <name>` and `template example [name]`: each writes a template as a
// folder, says what its files are and what to run next. They never write into a folder that is there.
// `template example --list` names the example templates and writes nothing.
import { sep } from "node:path";
import {
  builtinTemplates,
  NEW_TEMPLATE,
  TEMPLATE_EXAMPLES,
  templateFile,
  templateNameProblem,
  type TemplateExample,
} from "../engine/index.ts";
import { browserNote } from "./browser.ts";
import { COMMAND, nextCommand } from "./name.ts";
import { isThere, refuseExisting, writeFiles, type NewFile } from "./new-files.ts";
import { columns, jsonLine, textLines } from "./output.ts";
import { fileError, usageError } from "./problems.ts";
import { isTemplateFolder } from "./template-option.ts";

/** The options of both commands, as parsed. */
export interface TemplateOptions {
  readonly dir?: string;
  readonly list?: boolean;
  readonly json?: boolean;
}

const usageOf = (command: string) => `Run "${COMMAND} template ${command} --help" for the usage.`;

/** The folder of the template `name` in `dir`, as a reader types it: "/" works on Windows too. */
function folderIn(dir: string | undefined, name: string): string {
  if (dir === undefined) return name;
  if (dir === "") throw usageError("--dir names no folder.", `Write --dir <folder>.`);
  return dir.endsWith("/") || dir.endsWith(sep) ? `${dir}${name}` : `${dir}/${name}`;
}

/** A template to write: its folder, and its files with what each is. */
interface NewTemplate {
  readonly folder: string;
  readonly from: string;
  readonly files: Readonly<Record<string, string>>;
}

const filesOf = ({ folder, from, files }: NewTemplate): NewFile[] =>
  Object.keys(files).map((file) => ({
    path: `${folder}/${file}`,
    from: templateFile(from, file),
  }));

/** Writes `templates`, the last one the one asked for, and says so, with what to run next. */
async function write(
  templates: readonly [...NewTemplate[], NewTemplate],
  notes: readonly string[],
  schemaBase: string,
  json: boolean,
): Promise<string> {
  const hint = "Give another name, or another folder with --dir.";
  await refuseExisting(
    templates.map(({ folder }) => folder),
    hint,
  );
  const files = templates.flatMap(filesOf);
  await writeFiles(files, schemaBase, hint);
  const { folder } = templates[templates.length - 1] as NewTemplate;
  const { command: next, line } = nextCommand(`${COMMAND} template preview`, folder);
  if (json) return jsonLine({ template: folder, files: files.map(({ path }) => path), next });
  return textLines([
    "Wrote:",
    ...columns(
      templates.flatMap((each) =>
        Object.entries(each.files).map(([file, text]) => [`${each.folder}/${file}`, text] as const),
      ),
    ),
    ...notes,
    "Next, print a sample report with it:",
    line,
    "Then change its files and print again. Check them before others use it:",
    nextCommand(`${COMMAND} template check`, folder).line,
    ...browserNote(),
  ]);
}

/** Writes the smallest template under the name `names` holds; returns what goes to standard output. */
export async function newTemplate(
  names: readonly string[],
  { dir, json = false }: TemplateOptions,
  schemaBase: string,
): Promise<string> {
  const [name, second] = names;
  if (name === undefined || second !== undefined) {
    throw usageError("Give one name for the template.", usageOf("new"));
  }
  const problem = templateNameProblem(name);
  if (problem !== undefined) throw usageError(problem, `Such as: ${COMMAND} template new acme`);
  if (Object.hasOwn(builtinTemplates(), name)) {
    throw usageError("A built-in template has this name.", "Give yours another name.");
  }
  const template = { folder: folderIn(dir, name), from: "new", files: NEW_TEMPLATE };
  return write([template], [], schemaBase, json);
}

/** The example template `name`, or the first one without a name; a usage error for any other. */
function exampleNamed(name: string | undefined): TemplateExample {
  if (name === undefined) return TEMPLATE_EXAMPLES[0];
  const found = TEMPLATE_EXAMPLES.find((example) => example.name === name);
  if (found !== undefined) return found;
  const names = TEMPLATE_EXAMPLES.map((example) => example.name).join(", ");
  throw usageError(
    "There is no example template of this name.",
    `The examples: ${names}. For a template of your own, run "${COMMAND} template new <name>".`,
  );
}

/** What `template example --list` prints. */
function listText(json: boolean): string {
  if (json) {
    const templates = TEMPLATE_EXAMPLES.map(({ name, text, extends: base, files }) => ({
      name,
      text,
      ...(base === undefined ? {} : { extends: base }),
      files: Object.keys(files),
    }));
    return jsonLine({ templates });
  }
  return textLines([
    `Example templates. "${COMMAND} template example <name>" writes one as a folder:`,
    ...columns(
      TEMPLATE_EXAMPLES.map(({ name, text }, index) => [
        name,
        index === 0 ? `${text} (the default)` : text,
      ]),
    ),
  ]);
}

/**
 * Writes the example template `names` holds, with the one it extends unless a template of that name is
 * there, or lists them; returns what goes to standard output.
 */
export async function exampleTemplate(
  names: readonly string[],
  { dir, list = false, json = false }: TemplateOptions,
  schemaBase: string,
): Promise<string> {
  if (names.length > (list ? 0 : 1)) {
    throw usageError(list ? "--list takes no name." : "Give one name.", usageOf("example"));
  }
  if (list) return listText(json);
  const asNew = (example: TemplateExample): NewTemplate => ({
    folder: folderIn(dir, example.name),
    from: example.name,
    files: example.files,
  });
  const example = exampleNamed(names[0]);
  const template = asNew(example);
  const base = example.extends === undefined ? undefined : asNew(exampleNamed(example.extends));
  if (base === undefined) return write([template], [], schemaBase, json);
  const kept = await isThere(base.folder);
  if (kept && !(await isTemplateFolder(base.folder))) {
    throw fileError(
      "file-exists",
      `${template.folder} extends ${base.folder}, and what is there under this name is no template. Nothing was written.`,
      "Move it away, or write both into another folder with --dir.",
    );
  }
  const note = kept
    ? `It extends ${base.folder}, which was there and stays as it is.`
    : `It extends ${base.folder}: keep both folders side by side.`;
  return write(kept ? [template] : [base, template], [note], schemaBase, json);
}
