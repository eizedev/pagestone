// The operator's own fonts, from the folder the setting fonts.dir names
// (docs/concepts/fonts.md#your-own-fonts). Each TTF, OTF, WOFF or WOFF2 file in it is one weight of a
// family, by what the file itself says, not by its name. They are read once, when an interface reads
// its settings, within FONT_FOLDER_LIMITS. A file that cannot be used is kept as a broken one, with
// its problem, and the others are read all the same. Other files, such as a licence, are left alone.
import { extname, join } from "node:path";
import {
  brokenBy,
  byName,
  bytesOf,
  inside,
  knownFirst,
  namesIn,
  openFolder,
  OperatorFolderError,
  overMost,
  shownAt,
  type BrokenEntry,
  type OperatorFolder,
} from "../util/operator-folder.ts";
import { readFont, type OperatorFont } from "./font-file.ts";
import { FontFileError } from "./tables.ts";

/**
 * The limits of what is read from fonts.dir, each checked before what it counts is read.
 * @internal exported for its test
 */
export const FONT_FOLDER_LIMITS = Object.freeze({
  /** Font files: several families with every weight, upright and italic. */
  files: 64,
  /** Bytes of one file. A Latin font has up to about 1 MB, one weight of a Japanese one 5 MB. */
  fileBytes: 8 * 1024 * 1024,
  /**
   * Bytes of all files together. Those of the families a design names go whole into the HTML of each
   * document, where they take a third more, and leave half of its limit (templates/limits.ts).
   */
  folderBytes: 24 * 1024 * 1024,
});

/** The endings of font files; a collection has one too, so that it is refused and not overlooked. */
const ENDINGS = new Set([".ttf", ".otf", ".woff", ".woff2", ".ttc", ".otc"]);

/** The operator's fonts by the name of their file. */
export type OperatorFonts = Readonly<Record<string, OperatorFont>>;

/** What fonts.dir holds. */
export interface FontFolder {
  readonly files: OperatorFonts;
  readonly broken: readonly BrokenEntry[];
}

/** What two files must not both be: CSS takes one file for a family's weight and style. */
const faceOf = ({ family, weight, italic }: OperatorFont): string =>
  `${family.toLowerCase()} ${String(weight)}${italic ? " italic" : ""}`;

/** The font of the file `name`; the object of `last` where the file is the same. */
async function fontOf(
  root: OperatorFolder,
  name: string,
  last: OperatorFont | undefined,
  left: number,
): Promise<OperatorFont> {
  const at = shownAt(name);
  const { real } = await inside(root, join(root.root, name), at);
  const { fileBytes, folderBytes } = FONT_FOLDER_LIMITS;
  const tooLarge =
    left < fileBytes
      ? `The fonts of the folder have more than ${String(folderBytes)} bytes together.`
      : `It has more than ${String(fileBytes)} bytes.`;
  const content = await bytesOf(real, Math.min(left, fileBytes), at, tooLarge);
  if (last?.content.equals(content) === true) return last;
  try {
    return readFont(content);
  } catch (error) {
    if (!(error instanceof FontFileError)) throw error;
    throw new OperatorFolderError(at, error.message);
  }
}

/**
 * The fonts in the folder `dir`, and the files that cannot be used: each keeps its font of `last`,
 * the state before, where it had one. An empty `dir` is no folder. Throws an OperatorFolderError for
 * a folder that cannot be read.
 */
export async function readFontFolder(dir: string, last: OperatorFonts = {}): Promise<FontFolder> {
  if (dir === "") return { files: {}, broken: [] };
  const root = await openFolder(dir, "fonts.dir");
  const names = (await namesIn(root.root, "")).filter((name) =>
    ENDINGS.has(extname(name).toLowerCase()),
  );
  const fonts = new Map<string, OperatorFont>();
  const broken: BrokenEntry[] = [];
  const faces = new Map<string, string>();
  let left = FONT_FOLDER_LIMITS.folderBytes;
  for (const [i, name] of knownFirst(names, last, (each) => each).entries()) {
    const { files: most } = FONT_FOLDER_LIMITS;
    const before = Object.hasOwn(last, name) ? last[name] : undefined;
    if (i >= most) {
      broken.push(overMost(shownAt(name), name, most, "fonts"));
      continue;
    }
    let font = before;
    try {
      font = await fontOf(root, name, before, left);
      const other = faces.get(faceOf(font));
      if (other !== undefined) {
        font = undefined;
        const message = `It is the same family, weight and style as ${shownAt(other)}, which prints. Remove one of them.`;
        throw new OperatorFolderError(shownAt(name), message);
      }
    } catch (error) {
      broken.push(brokenBy(error, name));
    }
    if (font === undefined) continue;
    left -= font.content.length;
    faces.set(faceOf(font), name);
    fonts.set(name, font);
  }
  return { files: byName(fonts), broken };
}

/**
 * The fonts in the folder `dir`, as readFontFolder reads them; for a folder that cannot be read, those
 * of `last`, with the folder itself as the broken entry.
 */
export async function readFontFolderOrLast(dir: string, last: OperatorFonts): Promise<FontFolder> {
  try {
    return await readFontFolder(dir, last);
  } catch (error) {
    return { files: last, broken: [brokenBy(error, undefined)] };
  }
}
