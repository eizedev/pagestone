// The single files of the operator's that settings name: the design of design.file and the logo of
// branding.logo. Like the files of the folders (folders.ts), a broken one stops no start and no
// server: it stays in its last good state, and without one only the prints that need it are
// refused, with the reason. The default template of templates.default, a name, follows the same
// rule where a request names no template (templates/catalogue.ts).
import { isDeepStrictEqual } from "node:util";
import { BLOCK_LIMITS } from "../blocks/limits.ts";
import { BrandingError } from "../branding.ts";
import { readBrandingLogo } from "../logo.ts";
import type { FontFolder } from "../fonts/folder.ts";
import type { Logo, TokenDocument } from "../schema/types.ts";
import { DesignFileError, readDesignFile } from "../tokens/design-file.ts";
import type { Settings } from "./settings.ts";

/** A file a setting names, as it was last read: neither field before, and for a setting without one. */
export interface OperatorFile<T, E extends Error> {
  /** What prints: what the file holds, or held when it was last fine. */
  readonly value: T | undefined;
  /** What is wrong with the file now. */
  readonly error: E | undefined;
}

/** A file nothing has read yet, or of a setting that names none. */
export const UNREAD = Object.freeze({ value: undefined, error: undefined });

/** Both files. */
export interface OperatorFiles {
  readonly design: OperatorFile<TokenDocument, DesignFileError>;
  readonly logo: OperatorFile<Logo, BrandingError>;
}

/** Where a file's last good state comes from. */
export interface LastFiles {
  readonly design: () => Promise<TokenDocument | undefined>;
  readonly logo: () => Promise<Logo | undefined>;
}

/** No last good state, as for a command. */
export const NO_LAST: LastFiles = {
  design: () => Promise.resolve(undefined),
  logo: () => Promise.resolve(undefined),
};

/** What `read` gives; or the state before with the problem. An unchanged file is the same object. */
async function latest<T, E extends Error>(
  read: () => Promise<T | undefined>,
  before: () => Promise<T | undefined>,
  problem: abstract new (...args: never[]) => E,
): Promise<OperatorFile<T, E>> {
  try {
    const value = await read();
    const last = value === undefined ? undefined : await before();
    return Object.freeze({
      value: isDeepStrictEqual(value, last) ? last : value,
      error: undefined,
    });
  } catch (error) {
    if (!(error instanceof problem)) throw error;
    return Object.freeze({ value: await before(), error });
  }
}

/** The operator's logo in the file `path`, within the limits of the renders. */
export const readLogo = ({ branding, blockLimits }: Settings, path = branding.logo) =>
  readBrandingLogo({ name: branding.name, logo: path }, { ...BLOCK_LIMITS, ...blockLimits });

/** Both files of `settings`, read again, over their `last` good state. The design may name `fonts`. */
export async function readOperatorFiles(
  settings: Settings,
  fonts: FontFolder,
  last: LastFiles,
): Promise<OperatorFiles> {
  const { file } = settings.design;
  const readDesign = () =>
    file === null ? Promise.resolve(undefined) : readDesignFile(file, fonts);
  return {
    design: await latest(readDesign, last.design, DesignFileError),
    logo: await latest(() => readLogo(settings), last.logo, BrandingError),
  };
}

/** Whether a problem of a file may be gone at the next try although the file is the same. */
export const mayPass = ({ design, logo }: OperatorFiles): boolean =>
  design.error?.passing === true || logo.error?.passing === true;
