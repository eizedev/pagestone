// The operator's branding: the name, links and texts that people see in place of Pagestone's
// (decision 0002). It is one typed object for every interface, made from the operator's settings
// branding.* (settings/branding.ts). This file is the one place for the defaults and for the rule
// of each value: no other text of the engine or an interface names Pagestone or links its docs, and
// test/repository/branding.test.ts checks it.
import { BASE_ADDRESS_RULE, baseAddress } from "./util/base-address.ts";
import { UNPRINTABLE } from "./util/printable.ts";

/** The docs site, which also publishes the JSON Schemas under schemas/. */
const DEFAULT_DOCS_URL = "https://pagestone.dev/";

/** Where the JSON Schemas are published by default: the docs site, which serves docs/schemas/. */
export const DEFAULT_SCHEMA_BASE = `${DEFAULT_DOCS_URL}schemas/`;

/** What an operator sets. Each field left out takes its default; `null` switches a field off. */
export interface BrandingSettings {
  /** The name people see. Default "Pagestone". */
  readonly name?: string | undefined;
  /** The base of every docs link, ending with `/`; `null` for no docs links at all. */
  readonly docsUrl?: string | null | undefined;
  /** The base of the JSON Schemas' `$id` values, ending with `/`. */
  readonly schemaBaseUrl?: string | undefined;
  /** The icon, a PNG file, for the server and MCP (#31, #40); `null` for none. Default none. */
  readonly icon?: string | null | undefined;
  /** The logo on covers, a PNG or JPEG file (logo.ts); `null` for none. Default none. */
  readonly logo?: string | null | undefined;
  /** One line that says where to get help; `null` for none. */
  readonly support?: string | null | undefined;
  /** The producer in every PDF's metadata. Default: the name. */
  readonly pdfProducer?: string | undefined;
  /** The `User-Agent` of webhook requests (#36). Default: the name, in ASCII. */
  readonly webhookUserAgent?: string | undefined;
}

/** The branding with every default filled in, as resolveBranding returns it. */
export type Branding = {
  readonly [Key in keyof BrandingSettings]-?: Exclude<BrandingSettings[Key], undefined>;
};

export type BrandingSetting = keyof Branding;

/** The settings an operator can switch off: no docs links, no icon, no logo, no support line. */
export const SWITCHABLE = Object.freeze(["docsUrl", "icon", "logo", "support"] as const);

/** The most characters of a setting: a name is one short line, a link or a file path longer. */
export const BRANDING_LIMITS = Object.freeze({ name: 64, line: 200, address: 2000 });

/**
 * The command, on every installation (decision 0002). A hint that says what to type names it, not
 * the display name, which may be no command at all, such as "Acme Reports". The command line also
 * uses it as its display name without a setting.
 */
export const COMMAND = "pagestone";

/** The name without a setting, which the producer and the User-Agent follow. */
const DEFAULT_NAME = "Pagestone";

/** The branding without any setting: Pagestone's name, docs and issue tracker. */
export const DEFAULT_BRANDING: Branding = Object.freeze({
  name: DEFAULT_NAME,
  docsUrl: DEFAULT_DOCS_URL,
  schemaBaseUrl: DEFAULT_SCHEMA_BASE,
  icon: null,
  logo: null,
  support: "Questions and bugs: https://github.com/eizedev/pagestone/issues",
  pdfProducer: DEFAULT_NAME,
  webhookUserAgent: DEFAULT_NAME,
});

/** A setting the operator gave that cannot be used. The message names the setting, not its value. */
export class BrandingError extends Error {
  readonly code: "branding-invalid" | "branding-unreadable" = "branding-invalid";
  readonly setting: BrandingSetting;

  constructor(setting: BrandingSetting, message: string, options?: ErrorOptions) {
    super(`The branding setting ${setting} ${message}`, options);
    this.name = "BrandingError";
    this.setting = setting;
  }
}

/**
 * A file a branding setting names that cannot be read: missing, no regular file, or refused by the
 * system. Its code leads the command line to its exit code for files (3); the server does not start.
 */
export class BrandingFileError extends BrandingError {
  override readonly code = "branding-unreadable";

  constructor(setting: BrandingSetting, message: string, options?: ErrorOptions) {
    super(setting, message, options);
    this.name = "BrandingFileError";
  }
}

/** A text of one line within `limit` characters, without control or formatting characters. */
function line(setting: BrandingSetting, value: string, limit: number): string {
  const text = value.trim();
  if (text === "") throw new BrandingError(setting, "is empty.");
  if (new RegExp(UNPRINTABLE.source, "u").test(text)) {
    throw new BrandingError(setting, "holds a control or formatting character.");
  }
  if (Array.from(text).length > limit) {
    throw new BrandingError(setting, `has more than ${String(limit)} characters.`);
  }
  return text;
}

/** A base address, as links and `$id` values are built on it (util/base-address.ts). */
function base(setting: BrandingSetting, value: string): string {
  const url = baseAddress(line(setting, value, BRANDING_LENGTHS[setting]));
  if (url === undefined) throw new BrandingError(setting, BASE_ADDRESS_RULE);
  return url.href;
}

/**
 * The name in visible ASCII, as a header value: decomposed to ASCII where Unicode defines it (accents
 * dropped), other characters left out, and cut to the length of a support line.
 */
function asciiOf(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, BRANDING_LIMITS.line)
    .trim();
  // a name without any ASCII character still gets a neutral User-Agent, never Pagestone's
  return ascii === "" ? "report-engine" : ascii;
}

/** The most characters of each setting: its kind of text in BRANDING_LIMITS. */
export const BRANDING_LENGTHS: Readonly<Record<BrandingSetting, number>> = Object.freeze({
  name: BRANDING_LIMITS.name,
  docsUrl: BRANDING_LIMITS.address,
  schemaBaseUrl: BRANDING_LIMITS.address,
  icon: BRANDING_LIMITS.address,
  logo: BRANDING_LIMITS.address,
  support: BRANDING_LIMITS.line,
  pdfProducer: BRANDING_LIMITS.name,
  webhookUserAgent: BRANDING_LIMITS.line,
});

/** The settings whose default follows the name: setting the name alone renames them too. */
export const FOLLOW_NAME: readonly BrandingSetting[] = Object.freeze([
  "pdfProducer",
  "webhookUserAgent",
]);

/**
 * The settings whose default is Pagestone's own: its docs site and its issue tracker. Once the
 * name is changed they have none unless they are set, so a renamed service sends nobody to
 * Pagestone's site.
 */
export const PAGESTONE_LINKS = Object.freeze(["docsUrl", "support"] as const);

/** Whether `setting` is one of PAGESTONE_LINKS. */
export const isPagestoneLink = (setting: BrandingSetting) =>
  (PAGESTONE_LINKS as readonly BrandingSetting[]).includes(setting);

/** A line of its setting's length, or a BrandingError. */
const plain = (setting: BrandingSetting) => (value: string) =>
  line(setting, value, BRANDING_LENGTHS[setting]);

/** The rule of each setting: the value as it is used, or a BrandingError. */
const RULES: Readonly<Record<BrandingSetting, (value: string) => string>> = {
  name: plain("name"),
  docsUrl: (value) => base("docsUrl", value),
  schemaBaseUrl: (value) => base("schemaBaseUrl", value),
  icon: plain("icon"),
  logo: plain("logo"),
  support: plain("support"),
  pdfProducer: plain("pdfProducer"),
  webhookUserAgent: (value) => {
    if (!/^[\x20-\x7e]*$/.test(value)) {
      throw new BrandingError("webhookUserAgent", "must be visible ASCII, as a header value is.");
    }
    return plain("webhookUserAgent")(value);
  },
};

/**
 * The value of one setting as it is used, trimmed, an address in its normal form. Throws a
 * BrandingError for a value that cannot be used: empty, with a control character, too long, an
 * address that is not absolute or does not end with `/`, or a User-Agent outside visible ASCII.
 */
export function checkBrandingValue(setting: BrandingSetting, value: string): string {
  return RULES[setting](value);
}

/**
 * The branding of `settings`, every default filled in. The producer and the User-Agent follow the
 * name unless they are set, so setting the name alone renames every text, and the docs links and
 * the support line are off unless they are set (PAGESTONE_LINKS). Throws a BrandingError,
 * as checkBrandingValue does, for a value that cannot be used.
 */
export function resolveBranding(settings: BrandingSettings = {}): Branding {
  const checked = <Key extends BrandingSetting>(setting: Key) => {
    const value = settings[setting];
    return typeof value === "string" ? checkBrandingValue(setting, value) : value;
  };
  const name = checked("name") ?? DEFAULT_BRANDING.name;
  const isRenamed = renamed({ name });
  // undefined takes the default, or none for Pagestone's links under another name; null, where
  // the type allows it, switches the setting off
  const orDefault = <Key extends (typeof SWITCHABLE)[number]>(setting: Key) => {
    const value = checked(setting);
    if (value !== undefined) return value;
    return isRenamed && isPagestoneLink(setting) ? null : DEFAULT_BRANDING[setting];
  };
  return Object.freeze({
    name,
    docsUrl: orDefault("docsUrl"),
    schemaBaseUrl: checked("schemaBaseUrl") ?? DEFAULT_BRANDING.schemaBaseUrl,
    icon: orDefault("icon"),
    logo: orDefault("logo"),
    support: orDefault("support"),
    pdfProducer: checked("pdfProducer") ?? name,
    webhookUserAgent: checked("webhookUserAgent") ?? asciiOf(name),
  });
}

/**
 * Whether `branding` gives a name other than Pagestone's: the command line then shows it, and the
 * REST server's docs, which name Pagestone throughout, are off under docs.serve `auto`.
 */
export function renamed(branding: Pick<Branding, "name">): boolean {
  return branding.name !== DEFAULT_BRANDING.name;
}

/** The link to a page of the docs, such as `concepts/printing/`, or undefined without docs links. */
export function docsLink(branding: Branding, page: string): string | undefined {
  return branding.docsUrl === null ? undefined : new URL(page, branding.docsUrl).href;
}
