// What the settings hold of the folders of a server: the operator's templates and reports, how the
// REST server takes over changes in them, and the folder of its own. settings.ts puts them together;
// folders.ts reads what the operator's folders hold.
import type { UploadSettings } from "./uploads.ts";
import type { OperatorFile } from "./operator-files.ts";
import type { TokenDocument } from "../schema/types.ts";
import type { DesignFileError } from "../tokens/design-file.ts";
import type { OperatorFonts } from "../fonts/folder.ts";
import type { StoredReports } from "../reports/stored.ts";
import type { Catalogue } from "../templates/catalogue.ts";
import type { BrokenEntry } from "../util/operator-folder.ts";

/** The operator's own templates (docs/concepts/templates.md#your-own-templates). */
export interface TemplateSettings {
  /** The folder of the operator's templates, made absolute by the check; empty for none. */
  readonly dir: string;
  /** The template of a request and a report that name none: one of `catalogue`, if it is right. */
  readonly default: string;
  /**
   * The built-in templates and those of `dir`, once loadSettings (folders.ts) has read them;
   * undefined before, and renderOptionsOf refuses settings with a folder it has not read.
   */
  readonly catalogue: Catalogue | undefined;
  /** The templates of `dir` that cannot be used: each stops only the requests that use it. */
  readonly broken: readonly BrokenEntry[];
}

/** The operator's design, which prints where a report has none of its own. */
export interface DesignSettings extends Pick<
  OperatorFile<TokenDocument, DesignFileError>,
  "value" | "error"
> {
  /** The file of the design, made absolute by the check; null for none. */
  readonly file: string | null;
}

/** The operator's own fonts (docs/concepts/fonts.md#your-own-fonts). */
export interface FontSettings {
  /** The folder of the font files, made absolute by the check; empty for none. */
  readonly dir: string;
  /** The fonts of `dir`, once loadSettings has read them, as TemplateSettings.catalogue. */
  readonly files: OperatorFonts | undefined;
  /** The files of `dir` that cannot be used: each prints in its last good state or not at all. */
  readonly broken: readonly BrokenEntry[];
}

/** The operator's reports (docs/concepts/reports.md), and how people may upload their own. */
export interface ReportSettings extends UploadSettings {
  /** The folder of the reports, made absolute by the check; empty for none. */
  readonly dir: string;
  /** The reports of `dir`, once loadSettings has read them, as TemplateSettings.catalogue. */
  readonly stored: StoredReports | undefined;
  /** The files of `dir` that are no reports: each stops only the requests that name it. */
  readonly broken: readonly BrokenEntry[];
}

/** How the REST server takes over changes in the operator's files. */
export interface FolderSettings {
  /** How long the server waits from one look at the files to the next; 0 for no look. */
  readonly reloadMs: number;
}

/** Where the REST server keeps what must outlive a restart, such as the last good state (last-good.ts). */
export interface StorageSettings {
  /** The folder, made absolute by the check; empty for none. */
  readonly dir: string;
}

/**
 * The folders of a server that sets nothing: a change prints within 20 s, two looks, and a look
 * reads no file, only what the system says of each.
 */
export const FOLDER_DEFAULTS: FolderSettings = { reloadMs: 10_000 };

/** A server that sets nothing keeps nothing for its next start. */
export const STORAGE_DEFAULTS: StorageSettings = { dir: "" };
