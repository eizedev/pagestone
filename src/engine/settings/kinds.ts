// The kinds of setting (settings.ts): what each one holds, its default and the variable that sets
// it. The check (check.ts), the schema (schema.ts) and the reference page are made per kind.
import type { IssuerEntry } from "../auth/issuers.ts";
import type { TokenEntry } from "../auth/tokens.ts";

/** What every setting has, whatever its kind. */
export interface SettingBase {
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
   * The most it can be: where the engine refuses a larger value, else UNBOUNDED, where only the
   * check's own rule of a safe integer holds. It is not a measured ceiling (#237).
   */
  readonly max: number;
  /** Why the engine refuses a value above `max`, in a few words; null for UNBOUNDED. */
  readonly maxReason: string | null;
}

/** A setting that is true or false; one of auth, set only in the file, has no variable. */
export interface BooleanSetting extends SettingBase {
  readonly kind: "boolean";
  readonly default: boolean;
}

/** A setting that names a host to listen on: an IP address or a host name. */
export interface HostSetting extends SettingBase {
  readonly kind: "host";
  readonly variable: string;
  readonly default: string;
}

/**
 * A list of the sign-in: the static API tokens or the OpenID Connect issuers. Only in the file,
 * and without a default: without both, the server has no sign-in.
 */
export interface ListSetting extends SettingBase {
  readonly kind: "tokens" | "issuers";
  readonly variable: null;
  readonly default: null;
}

/**
 * A setting that names a folder by its absolute path. Its default is empty: the server then makes
 * a new folder under the system's temporary folder at each start.
 */
export interface FolderSetting extends SettingBase {
  readonly kind: "folder";
  readonly variable: string;
  readonly default: "";
}

/**
 * A setting that is the address callers reach the server at. Its default is empty: the server then
 * takes the Host a request names, and only loopback names pass its MCP endpoint's check.
 */
export interface UrlSetting extends SettingBase {
  readonly kind: "url";
  readonly variable: string;
  readonly default: "";
}

/** A setting that is one of a few words, such as the log's level. */
export interface ChoiceSetting extends SettingBase {
  readonly kind: "choice";
  readonly variable: string;
  readonly default: string;
  readonly values: readonly string[];
}

export type Setting =
  | IntegerSetting
  | BooleanSetting
  | HostSetting
  | FolderSetting
  | UrlSetting
  | ChoiceSetting
  | ListSetting;

/** The value of a setting, of its kind. */
export type SettingValue =
  number | boolean | string | readonly TokenEntry[] | readonly IssuerEntry[];
