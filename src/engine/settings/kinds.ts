// The kinds of the operator's settings: what each kind holds, its default and its environment
// variable, and which of them are paths. The table of every setting is settings.ts, which checks
// nothing; check.ts checks a value of each kind.
import type { IssuerEntry } from "../auth/issuers.ts";
import type { TokenEntry } from "../auth/tokens.ts";

/** What every setting has, whatever its kind. */
interface SettingBase {
  /** The key in the configuration, such as `limits.budget.pages`. */
  readonly key: string;
  /**
   * The environment variable that sets it, made from the key by variableOf; null for a setting
   * set only in the configuration file.
   */
  readonly variable: string | null;
  /** The docs page and section with the setting's reason, relative to docs/. */
  readonly docs: string;
}

/** A setting that is a whole number in a range, such as every limit. */
export interface IntegerSetting extends SettingBase {
  readonly kind: "integer";
  readonly variable: string;
  readonly default: number;
  readonly min: number;
  /**
   * The most it can be: its measured ceiling (ceilings.ts), else where the runtime refuses a larger
   * value, else UNBOUNDED, where only the check's own rule of a safe integer holds.
   */
  readonly max: number;
  /** Why the check refuses a value above `max`, in a few words; null for UNBOUNDED. */
  readonly maxReason: string | null;
  /** Whether `max` is a measured ceiling rather than a bound of the runtime. */
  readonly measured: boolean;
}

/** The top of a setting's range, why the check refuses a larger value, and whether it is measured. */
export interface Bound {
  readonly max: number;
  readonly reason: string;
  readonly measured: boolean;
}

/** A setting that is true or false; one of auth, set only in the file, has no variable. */
interface BooleanSetting extends SettingBase {
  readonly kind: "boolean";
  readonly default: boolean;
}

/** A setting that names a host to listen on: an IP address or a host name. */
interface HostSetting extends SettingBase {
  readonly kind: "host";
  readonly variable: string;
  readonly default: string;
}

/**
 * A list of the sign-in: the static API tokens or the OpenID Connect issuers. Only in the file,
 * and without a default: without both, the server has no sign-in.
 */
interface SignInListSetting extends SettingBase {
  readonly kind: "tokens" | "issuers";
  readonly variable: null;
  readonly default: null;
}

/**
 * A setting that names a folder by its path. Its default is empty, which `unset` says in words:
 * jobs.dir then makes a new folder under the system's temporary folder at each start, and
 * templates.dir offers only the built-in templates, fonts.dir only the bundled fonts, and
 * reports.dir no report. A relative path is resolved (pathSetting).
 */
interface FolderSetting extends SettingBase {
  readonly kind: "folder";
  readonly variable: string;
  readonly default: "";
  /** What it is without a value, in words, as the reference page and the schema state it. */
  readonly unset: string;
}

/** A setting that is one of a few words, such as the log's level. */
export interface ChoiceSetting extends SettingBase {
  readonly kind: "choice";
  readonly variable: string;
  readonly default: string;
  readonly values: readonly string[];
}

/**
 * A setting that is a list of paths or of host names. A variable separates them: paths by the
 * system's path delimiter, as PATH does, host names by commas.
 */
export interface NamesSetting extends SettingBase {
  readonly kind: "names";
  readonly variable: string;
  readonly default: readonly string[];
  readonly of: "path" | "host";
  /** The most entries it may hold. */
  readonly max: number;
}

/**
 * A setting that is one line of text under a rule of its own, such as the branding's name or the
 * operator's locale tag. Its values hold only what was set; where `off` is true, `none` (or `null`
 * in the file) switches it off, and its value is then null.
 */
export interface LineSetting extends SettingBase {
  readonly kind: "line";
  readonly variable: string;
  /** Its default as the engine uses it, or null where it has none or follows another setting. */
  readonly default: string | null;
  /** What it is without a value, in words, where `default` is null: "none", "the name". */
  readonly unset: string;
  /**
   * Its default while `branding.name` is Pagestone, for a setting that has none under another name
   * (decision 0011). The schema keeps it out of its descriptions, which name no product (0005).
   */
  readonly nameDefault?: string;
  /**
   * What it allows, in words, as the reference page and the schema state it; each adds that `none`
   * switches it off where it can be.
   */
  readonly allowed: string;
  /** The most characters it may hold, for the schema; the check counts them itself. */
  readonly maxLength: number;
  /** Whether `none` switches it off. */
  readonly off: boolean;
  /** Whether it names a file, such as the branding's logo, whose relative path check.ts resolves. */
  readonly path?: boolean;
  /** The value as it is used, or the problem with it; the problem never quotes the value. */
  readonly check: (value: string) => { value: string } | { wrong: string };
}

/** A setting that is the address callers reach the server at (isPublicUrl); empty for none. */
interface UrlSetting extends SettingBase {
  readonly kind: "url";
  readonly variable: string;
  readonly default: "";
}

export type Setting =
  | IntegerSetting
  | BooleanSetting
  | HostSetting
  | FolderSetting
  | ChoiceSetting
  | SignInListSetting
  | NamesSetting
  | UrlSetting
  | LineSetting;

/** The value of a setting, of its kind; null for a text setting that is switched off. */
export type SettingValue =
  | number
  | boolean
  | string
  | null
  | readonly string[]
  | readonly TokenEntry[]
  | readonly IssuerEntry[];

/**
 * Whether `setting` names a file or a folder. check.ts resolves a relative value of it, from the
 * configuration file's folder or the working folder.
 */
export function pathSetting(setting: Setting): boolean {
  return (
    setting.kind === "folder" ||
    (setting.kind === "names" && setting.of === "path") ||
    (setting.kind === "line" && setting.path === true)
  );
}
