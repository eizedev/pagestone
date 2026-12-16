// The operator's branding: the name, links and texts that people see in place of Pagestone's
// (decision 0002). It is one typed object for every interface. The command line reads it from the
// PAGESTONE_BRANDING_ variables (brandingFromEnvironment); the configuration file of #30 gives the
// same settings. This file is the one place for the defaults: no other text of the engine or an
// interface names Pagestone or links its docs, and test/repository/branding.test.ts checks it.
import { UNPRINTABLE } from "./util/printable.ts";

/** The docs site, which also publishes the JSON Schemas under schemas/. */
const DEFAULT_DOCS_URL = "https://pagestone.eize.dev/";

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

/** The most characters of a setting: a name is one short line, a link or a file path longer. */
export const BRANDING_LIMITS = Object.freeze({ name: 64, line: 200, address: 2000 });

/** The name without a setting, which the producer and the User-Agent follow. */
const DEFAULT_NAME = "Pagestone";

/** The branding without any setting: Pagestone's name, docs and issue tracker. */
export const DEFAULT_BRANDING: Branding = Object.freeze({
  name: DEFAULT_NAME,
  docsUrl: DEFAULT_DOCS_URL,
  schemaBaseUrl: DEFAULT_SCHEMA_BASE,
  icon: null,
  support: "Questions and bugs: https://github.com/eizedev/pagestone/issues",
  pdfProducer: DEFAULT_NAME,
  webhookUserAgent: DEFAULT_NAME,
});

/** The environment variable of each setting. The value `none` switches a setting off where it can be. */
export const BRANDING_VARIABLES: Readonly<Record<BrandingSetting, string>> = Object.freeze({
  name: "PAGESTONE_BRANDING_NAME",
  docsUrl: "PAGESTONE_BRANDING_DOCS_URL",
  schemaBaseUrl: "PAGESTONE_BRANDING_SCHEMA_BASE_URL",
  icon: "PAGESTONE_BRANDING_ICON",
  support: "PAGESTONE_BRANDING_SUPPORT",
  pdfProducer: "PAGESTONE_BRANDING_PDF_PRODUCER",
  webhookUserAgent: "PAGESTONE_BRANDING_WEBHOOK_USER_AGENT",
});

/** A setting the operator gave that cannot be used. The message names the setting, not its value. */
export class BrandingError extends Error {
  readonly code = "branding-invalid";
  readonly setting: BrandingSetting;

  constructor(setting: BrandingSetting, message: string) {
    super(`The branding setting ${setting} ${message}`);
    this.name = "BrandingError";
    this.setting = setting;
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

/**
 * An absolute http or https address that ends with `/`, as links and `$id` values are built on it.
 * A query or a fragment would be dropped from every link built on it, and a user name or password
 * would be shown in every link, so each is refused.
 */
function base(setting: BrandingSetting, value: string): string {
  const text = line(setting, value, BRANDING_LIMITS.address);
  const url = URL.canParse(text) ? new URL(text) : undefined;
  const plain =
    url !== undefined && [url.search, url.hash, url.username, url.password].join("") === "";
  if (!plain || !["http:", "https:"].includes(url.protocol) || !text.endsWith("/")) {
    throw new BrandingError(
      setting,
      "must be an absolute http or https address that ends with /, without a query, fragment or user.",
    );
  }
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

/**
 * The branding of `settings`, every default filled in. The producer and the User-Agent follow the
 * name unless they are set, so setting the name alone renames every text. Throws a BrandingError
 * for a value that cannot be used: empty, with a control character, too long, or an address that
 * is not absolute or does not end with `/`.
 */
export function resolveBranding(settings: BrandingSettings = {}): Branding {
  const { docsUrl, icon, support, webhookUserAgent: agent } = settings;
  const name =
    settings.name === undefined
      ? DEFAULT_BRANDING.name
      : line("name", settings.name, BRANDING_LIMITS.name);
  if (agent !== undefined && !/^[\x20-\x7e]*$/.test(agent)) {
    throw new BrandingError("webhookUserAgent", "must be visible ASCII, as a header value is.");
  }
  return Object.freeze({
    name,
    docsUrl:
      docsUrl === undefined
        ? DEFAULT_BRANDING.docsUrl
        : docsUrl === null
          ? null
          : base("docsUrl", docsUrl),
    schemaBaseUrl: base("schemaBaseUrl", settings.schemaBaseUrl ?? DEFAULT_BRANDING.schemaBaseUrl),
    icon: icon == null ? null : line("icon", icon, BRANDING_LIMITS.address),
    support:
      support === undefined
        ? DEFAULT_BRANDING.support
        : support === null
          ? null
          : line("support", support, BRANDING_LIMITS.line),
    pdfProducer: line("pdfProducer", settings.pdfProducer ?? name, BRANDING_LIMITS.name),
    webhookUserAgent: line("webhookUserAgent", agent ?? asciiOf(name), BRANDING_LIMITS.line),
  });
}

/**
 * The settings in the PAGESTONE_BRANDING_ variables of `env`. An empty variable counts as not set;
 * `none` switches off the docs links, the icon or the support line. resolveBranding checks the values.
 */
export function brandingFromEnvironment(env: NodeJS.ProcessEnv): BrandingSettings {
  const read = (setting: BrandingSetting) => {
    const value = env[BRANDING_VARIABLES[setting]]?.trim() ?? "";
    return value === "" ? undefined : value;
  };
  const switchable = (setting: BrandingSetting) => {
    const value = read(setting);
    return value === "none" ? null : value;
  };
  return {
    name: read("name"),
    docsUrl: switchable("docsUrl"),
    schemaBaseUrl: read("schemaBaseUrl"),
    icon: switchable("icon"),
    support: switchable("support"),
    pdfProducer: read("pdfProducer"),
    webhookUserAgent: read("webhookUserAgent"),
  };
}

/** The link to a page of the docs, such as `concepts/printing/`, or undefined without docs links. */
export function docsLink(branding: Branding, page: string): string | undefined {
  return branding.docsUrl === null ? undefined : new URL(page, branding.docsUrl).href;
}
