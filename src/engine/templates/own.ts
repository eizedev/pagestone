// One template of the operator's, from its folder (docs/concepts/templates.md#your-own-templates): what
// each file in it is, and the template they make over the one it extends. Every file is optional. Every
// problem of the folder is found at once, each with its file, relative to templates.dir, and its place.
import { extname } from "node:path";
import type { FontFolder } from "../fonts/folder.ts";
import type { TokenDocument } from "../schema/types.ts";
import { designIn, problemsOver } from "../tokens/design-file.ts";
import { OperatorFolderError, shownAt } from "../util/operator-folder.ts";
import { createCatalogue, TemplateDefinitionError, type Template } from "./catalogue.ts";
import { DESIGN, isLogo, Problems, STYLES, type TemplateFiles } from "./folder-files.ts";
import { LAYOUT, MANIFEST } from "./manifest.ts";
import { lookOver, type Look } from "./look.ts";
import { tried } from "./trial.ts";
import { unknownUrls } from "./urls.ts";

/** The problem of a template that createCatalogue refuses, at what it is about. */
function refused({ about, reason }: TemplateDefinitionError, name: string): OperatorFolderError {
  const at =
    about === "name" ? shownAt(name) : shownAt(name, about === "contract" ? MANIFEST : about.file);
  return new OperatorFolderError(at, `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`);
}

/** What a template or a manifest says of its layout: one without a Liquid file of its own takes its base's. */
const layoutOf = ({
  entry,
  page,
  turnsSections,
  blockLimits,
  lineItemsTotalSize,
}: Partial<Template>) => ({
  ...(entry !== undefined && { entry }),
  ...(page !== undefined && { page }),
  ...(turnsSections !== undefined && { turnsSections }),
  ...(blockLimits !== undefined && { blockLimits }),
  ...(lineItemsTotalSize !== undefined && { lineItemsTotalSize }),
});

/** The look of the folder's own files, its design checked as it prints over `below`, in the bundled fonts and `fonts`. */
function lookIn(
  { source, manifest, logo }: TemplateFiles,
  below: TokenDocument | undefined,
  fonts: FontFolder,
  problems: Problems,
): Look {
  const { [DESIGN]: content } = source;
  const design = content === undefined ? undefined : designIn(content, below, fonts);
  if (design !== undefined && !("tokens" in design)) problems.add(DESIGN, design);
  const { header, footer } = manifest;
  return {
    ...(design !== undefined && "tokens" in design && { design }),
    ...(logo !== undefined && { logo }),
    ...(header !== undefined && { header }),
    ...(footer !== undefined && { footer }),
  };
}

/** The Liquid file the render starts with, where the folder has one of its own. */
const ownEntry = ({ manifest, texts }: TemplateFiles): string | undefined =>
  manifest.entry ?? (Object.hasOwn(texts, LAYOUT) ? LAYOUT : undefined);

/** Adds each Liquid and CSS file no layout of the template can use: one left without its manifest, or a typo. */
function checkUsed(files: TemplateFiles, problems: Problems): void {
  if (ownEntry(files) !== undefined) return;
  for (const file of Object.keys(files.texts)) {
    if (file === STYLES) continue;
    const message = `Nothing uses it: without ${LAYOUT}, or an entry in ${MANIFEST}, a template's own layout is only ${STYLES}.`;
    problems.add(file, [{ path: "", message }]);
  }
}

/** The template the files make over `base`, not checked yet. */
function laidOver(
  name: string,
  files: TemplateFiles,
  base: Template | undefined,
  look: Look | undefined,
): Template {
  const { source, manifest, texts, pictures } = files;
  const { version = "1.0.0", description, fields = base?.fields ?? {} } = manifest;
  // a manifest with an entry names every file it prints: its layout.css is one like any other
  const { [STYLES]: css, ...others } = texts;
  const follows = css !== undefined && manifest.entry === undefined;
  const entry = ownEntry(files);
  return {
    version,
    fields,
    ...(description !== undefined && { description }),
    ...(base !== undefined && entry === undefined && layoutOf(base)),
    ...layoutOf(manifest),
    ...(entry !== undefined && { entry }),
    name,
    files: { ...base?.files, ...(follows ? others : texts) },
    styles: { ...base?.styles, ...(follows && { [`${name}/${STYLES}`]: css }) },
    pictures: { ...base?.pictures, ...pictures },
    ...(look !== undefined && { look }),
    ...(base !== undefined && { base }),
    source,
  } as Template;
}

/** Where a file of `template` stands: in its own folder, or in the one of a template it extends. */
function placeOf(template: Template, file: string): string {
  if (file.includes("/")) return file;
  for (let at: Template | undefined = template; at !== undefined; at = at.base) {
    if (at.source !== undefined && Object.hasOwn(at.source, file)) return shownAt(at.name, file);
  }
  return shownAt(template.name, file);
}

/**
 * The template `name` its `files` make over `base`, the template it extends, checked and rendered
 * once as a trial. Its design may name the bundled fonts and `fonts`. Throws a TemplateFolderError with
 * every problem; one of the logo alone stays in `files.problems`.
 */
export async function templateOver(
  name: string,
  files: TemplateFiles,
  base: Template | undefined,
  fonts: FontFolder,
): Promise<Template> {
  const { problems } = files;
  // a file that cannot be read is missing below, which is no problem of its own
  const whole = !problems.any;
  checkUsed(files, problems);
  const own = lookIn(files, base?.look?.design, fonts, problems);
  const look = lookOver(base?.look, Object.keys(own).length === 0 ? undefined : own);
  const template = laidOver(name, files, base, look);
  const css = files.manifest.entry === undefined ? files.texts[STYLES] : undefined;
  // the template has no picture of a broken logo; any other file that cannot be read has its own problem
  const isBroken = (url: string) =>
    isLogo(url) && look?.logo !== undefined && "problem" in look.logo;
  const isKnown = (url: string) =>
    Object.hasOwn(template.pictures ?? {}, url) ||
    (!isBroken(url) && Object.hasOwn(files.source, url));
  const unknown = unknownUrls(css ?? "", isKnown);
  problems.more ||= unknown.more;
  for (const { name: url, line } of unknown.places) {
    const why = isBroken(url)
      ? "which cannot be used"
      : "which neither this template nor one it extends has";
    const message = `Line ${String(line)} names the picture ${JSON.stringify(shownAt(url))}, ${why}.`;
    problems.add(STYLES, [{ path: "", message }]);
  }
  if (!whole) problems.settle();
  const checked = await problems.catch(() => {
    try {
      // a template of its own, so a problem is about this one
      return createCatalogue([template])[name] ?? template;
    } catch (error) {
      throw error instanceof TemplateDefinitionError ? refused(error, name) : error;
    }
  });
  if (checked !== undefined) {
    await problems.catch(async () => {
      // the render starts with Liquid: a stylesheet as the entry would print as text
      if (extname(checked.entry) !== ".liquid") {
        throw new OperatorFolderError(shownAt(name, MANIFEST), "Its entry is a .liquid file.");
      }
      await tried(checked, (file) => placeOf(checked, file));
    });
  }
  problems.settle();
  return checked ?? template;
}

/** Throws the problems of the design in `files`, whose template has not changed: a font it names may be gone. */
export function checkFonts(
  files: TemplateFiles,
  base: Template | undefined,
  fonts: FontFolder,
): void {
  lookIn(files, base?.look?.design, fonts, files.problems);
  files.problems.settle();
}

/** Throws the problems the design of `template` has over the one of the operator's default template. */
export function checkOver(template: Template, under: Template): void {
  const { design } = template.look ?? {};
  const below = under.look?.design;
  if (design === undefined || below === undefined) return;
  const problems = new Problems(template.name);
  const found = problemsOver(below, design).map(({ path, message }) => ({
    path,
    message: `${message} The design prints over the one of the default template, ${under.name}.`,
  }));
  problems.add(DESIGN, found);
  problems.settle();
}
