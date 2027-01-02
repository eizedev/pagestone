// The files of one template's folder: which there may be, read within the limits, and each checked on its
// own. Every problem is kept with its file, so all of them show at once (own.ts adds the rest).
import { extname, join } from "node:path";
import type { FontFolder } from "../fonts/folder.ts";
import { designIn, type FileProblem } from "../tokens/design-file.ts";
import {
  brokenBy,
  bytesOf,
  inside,
  OperatorFolderError,
  shownAt,
  type BrokenEntry,
  type OperatorFolder,
} from "../util/operator-folder.ts";
import { MANIFEST, manifestIn, type Manifest } from "./manifest.ts";
import { TEMPLATE_LIMITS } from "./limits.ts";
import type { BrokenLogo } from "./look.ts";
import { PictureError, pictureFrom, type PictureLimits, type TemplatePicture } from "./pictures.ts";

const MIB = 1024 * 1024;

/** The limits of what is read from templates.dir, each checked before what it counts is read. */
export const TEMPLATE_FOLDER_LIMITS = Object.freeze({
  /** Templates in the folder: far more than the five built-in ones. */
  templates: 32,
  /** Files in one template's folder, its manifest included: the built-in ones have up to four. */
  files: 32,
  /** Bytes of one manifest: a few lines of JSON. */
  manifestBytes: 64 * 1024,
  /** Bytes of design.json: far more than the most tokens with notes of other tools. */
  designBytes: MIB,
  /**
   * Bytes of one template's Liquid and CSS files together: what the worker parses for one render
   * (TEMPLATE_LIMITS.parseChars, at least one byte per character). A larger template could never
   * render.
   */
  templateBytes: TEMPLATE_LIMITS.parseChars,
  /** Bytes of one template's pictures together, its logo too: each render holds them. */
  pictureBytes: 10 * MIB,
});

export const DESIGN = "design.json";
export const STYLES = "layout.css";
const TEXTS = [".liquid", ".css"];
const PICTURES = [".svg", ".png", ".jpg"];
const LOGOS: readonly string[] = ["logo.svg", "logo.png", "logo.jpg"];

/** Whether the file `name` is the template's logo. */
export const isLogo = (name: string): boolean => LOGOS.includes(name);

/** Whether a folder with the file `name` is a template. */
export const isTemplateFile = (name: string): boolean =>
  name === MANIFEST ||
  name === DESIGN ||
  name === STYLES ||
  isLogo(name) ||
  extname(name).toLowerCase() === ".liquid";

/** A problem of a template, in the file of it that is meant. */
type Problem = BrokenEntry["problems"][number];

/** Why a template cannot be used: each problem with its file, and whether the next try may help. */
export class TemplateFolderError extends Error {
  readonly problems: readonly Problem[];
  readonly passing: boolean;
  /** Whether there are more problems than these. */
  readonly more: boolean;

  constructor(problems: readonly Problem[], passing = false, more = false) {
    super(problems[0]?.message);
    this.name = "TemplateFolderError";
    this.problems = problems;
    this.passing = passing;
    this.more = more;
  }
}

/** `error` as the broken template `name`. */
export function brokenTemplate(error: unknown, name: string): BrokenEntry {
  if (!(error instanceof TemplateFolderError)) return brokenBy(error, name);
  const { problems, passing, more } = error;
  const file = problems[0]?.file ?? shownAt(name);
  return {
    file,
    name,
    problems: problems.map(({ file: other, ...problem }) =>
      other === undefined || other === file ? problem : { ...problem, file: other },
    ),
    ...(passing && { passing }),
    ...(more && { more }),
  };
}

/**
 * What collects the problems of the template `name` while the rest of it is still looked at. Those of its
 * logo stand apart: without it, the template prints all that does not show one.
 */
export class Problems {
  readonly name: string;
  readonly found: Problem[] = [];
  /** Whether a file has more problems than those in `found`. */
  more = false;
  #passing = false;

  constructor(name: string) {
    this.name = name;
  }

  add(file: string, problems: readonly FileProblem[]): void {
    this.found.push(...problems.map((problem) => ({ ...problem, file: shownAt(this.name, file) })));
  }

  /** What `work` gives; undefined, with the problem kept, when it fails with one of the folder. */
  async catch<T>(work: () => T | Promise<T>): Promise<T | undefined> {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof OperatorFolderError)) throw error;
      this.found.push({ file: error.at, path: "", message: error.message });
      this.#passing ||= error.passing;
      return undefined;
    }
  }

  /** Whether there are any but those of the logo. */
  get any(): boolean {
    return this.found.length > this.ofLogo.length;
  }

  get ofLogo(): readonly Problem[] {
    const logos = LOGOS.map((logo) => shownAt(this.name, logo));
    return this.found.filter(({ file = "" }) => logos.includes(file));
  }

  /** Every problem as one error. */
  error(): TemplateFolderError {
    return new TemplateFolderError(this.found, this.#passing, this.more);
  }

  /** Throws when there are any but those of the logo. */
  settle(): void {
    if (this.any) throw this.error();
  }
}

/** The files of a template's folder by what they are, before they are laid over the base. */
export interface TemplateFiles {
  readonly source: Readonly<Record<string, Uint8Array>>;
  readonly manifest: Manifest;
  readonly texts: Readonly<Record<string, string>>;
  readonly pictures: Readonly<Record<string, TemplatePicture>>;
  readonly logo?: TemplatePicture | BrokenLogo;
  /** What is wrong with single files; the template over its base adds the rest. */
  readonly problems: Problems;
}

const kindOf = (file: string) => extname(file).toLowerCase();

/** What is wrong with the file `name` besides its content, or undefined. */
function misplaced(name: string): string | undefined {
  if (name === MANIFEST || name === DESIGN) return undefined;
  // the kind in any case: a name in capitals is the name's problem, which createCatalogue names
  if (TEXTS.includes(kindOf(name)) || PICTURES.includes(kindOf(name))) return undefined;
  const pictures = PICTURES.join(", ");
  return `A template holds only ${MANIFEST}, ${DESIGN}, ${TEXTS.join(" and ")} files and pictures: ${pictures}.`;
}

/** Reads the files `names` of `folder`, whose links stay in `root`, each within what its kind has left. */
async function readFiles(
  root: OperatorFolder,
  folder: string,
  names: readonly string[],
  problems: Problems,
) {
  const { manifestBytes, designBytes, templateBytes, pictureBytes } = TEMPLATE_FOLDER_LIMITS;
  const left = { texts: templateBytes, pictures: pictureBytes };
  const over = (bytes: number) => `It has more than ${String(bytes)} bytes.`;
  const source: Record<string, Uint8Array> = {};
  const read = async (file: string) => {
    const at = shownAt(problems.name, file);
    const { real, folder: nested } = await inside(root, join(folder, file), at);
    if (nested) {
      const message = "It is a folder: a template's files lie directly in its own.";
      throw new OperatorFolderError(at, message);
    }
    const wrong = misplaced(file);
    if (wrong !== undefined) throw new OperatorFolderError(at, wrong);
    if (file === MANIFEST) return bytesOf(real, manifestBytes, at, over(manifestBytes));
    if (file === DESIGN) return bytesOf(real, designBytes, at, over(designBytes));
    const kind = TEXTS.includes(kindOf(file)) ? "texts" : "pictures";
    const tooLarge =
      kind === "texts"
        ? `The template's files have more than ${String(templateBytes)} bytes together, the most the template worker parses.`
        : `The template's pictures have more than ${String(pictureBytes)} bytes together.`;
    const content = await bytesOf(real, left[kind], at, tooLarge);
    left[kind] -= content.byteLength;
    return content;
  };
  for (const file of names) {
    const content = await problems.catch(() => read(file));
    if (content !== undefined) source[file] = content;
  }
  return source;
}

/** The text of `content`, or the problem of a file that is none. */
function textIn(content: Uint8Array, at: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    throw new OperatorFolderError(at, "The file is not UTF-8 text.");
  }
}

function pictureIn(content: Uint8Array, limits: PictureLimits, at: string): TemplatePicture {
  try {
    return pictureFrom(content, limits);
  } catch (error) {
    if (!(error instanceof PictureError)) throw error;
    throw new OperatorFolderError(at, error.message);
  }
}

/**
 * Throws the `problems` of a template whose base is not known, with those its design has on its own.
 * One with references is left out: they may mean tokens of the base.
 */
export function settleAlone(
  { [DESIGN]: content }: TemplateFiles["source"],
  fonts: FontFolder,
  problems: Problems,
): void {
  if (content !== undefined && !new TextDecoder().decode(content).includes('"{')) {
    const design = designIn(content, undefined, fonts);
    if (!("tokens" in design)) problems.add(DESIGN, design);
  }
  problems.settle();
}

/** The logo among the `pictures`, or why it cannot be used, which joins the `problems`. */
function logoIn(
  source: TemplateFiles["source"],
  pictures: TemplateFiles["pictures"],
  problems: Problems,
): TemplateFiles["logo"] {
  const [first = "", ...others] = Object.keys(source).filter(isLogo);
  if (others.length > 0) {
    const message = `It is one of several logos: ${[first, ...others].join(", ")}. Keep one.`;
    problems.add(first, [{ path: "", message }]);
  }
  const [wrong] = problems.ofLogo;
  if (wrong === undefined) return pictures[first];
  return { problem: `${wrong.file ?? shownAt(problems.name)}: ${wrong.message}` };
}

/**
 * The files of the template `name` in `folder`, whose links stay `within` a folder, each but the design checked on its own, with the
 * problems in them. Throws a TemplateFolderError when they do not tell what the template extends.
 */
export async function templateFiles(
  {
    name,
    folder,
    within,
    names,
  }: { name: string; folder: string; within: OperatorFolder; names: readonly string[] },
  limits: PictureLimits,
  fonts: FontFolder,
): Promise<TemplateFiles> {
  const problems = new Problems(name);
  const { files: most } = TEMPLATE_FOLDER_LIMITS;
  if (names.length > most) {
    const message = `It holds more than ${String(most)} files, the most it may.`;
    throw new TemplateFolderError([{ file: shownAt(name), path: "", message }]);
  }
  if (!names.some(isTemplateFile)) {
    const message = "The folder holds none of a template's files.";
    throw new TemplateFolderError([{ file: shownAt(name), path: "", message }]);
  }
  const source = await readFiles(within, folder, names, problems);
  const texts: Record<string, string> = {};
  const pictures: Record<string, TemplatePicture> = {};
  let manifest: Manifest | undefined = names.includes(MANIFEST) ? undefined : {};
  for (const [file, content] of Object.entries(source)) {
    const at = shownAt(name, file);
    await problems.catch(() => {
      if (file === MANIFEST) {
        const read = manifestIn(textIn(content, at), at);
        problems.add(
          MANIFEST,
          read.problems.map((message) => ({ path: "", message })),
        );
        if (read.tellsBase) ({ manifest } = read);
      } else if (TEXTS.includes(kindOf(file))) texts[file] = textIn(content, at);
      else if (file !== DESIGN) pictures[file] = pictureIn(content, limits, at);
    });
  }
  const logo = logoIn(source, pictures, problems);
  if (manifest === undefined) settleAlone(source, fonts, problems);
  return {
    source,
    manifest: manifest ?? {},
    texts,
    pictures,
    problems,
    ...(logo !== undefined && { logo }),
  };
}
