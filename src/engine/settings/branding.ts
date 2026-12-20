// The branding as settings: the name, links and texts people see in place of Pagestone's (decision
// 0002), each a line of text `branding.<name>` with the default of branding.ts and its rule there.
// settings.ts puts them into the table of every setting; brandingOf makes the branding the
// interfaces show from the checked values.
import {
  BRANDING_LENGTHS,
  BRANDING_LIMITS,
  BrandingError,
  checkBrandingValue,
  DEFAULT_BRANDING,
  FOLLOW_NAME,
  isPagestoneLink,
  PAGESTONE_LINKS,
  resolveBranding,
  SWITCHABLE,
  type Branding,
  type BrandingSetting,
} from "../branding.ts";
import { keysOf, variableOf } from "./define.ts";
import type { LineSetting, SettingValue } from "./kinds.ts";

/** Where each setting has its reason: what it changes and the rule of its value. */
const DOCS = "reference/branding.md#the-settings";

/** A line of `limit` characters at most, as the reference page states it. */
const lineOf = (limit: number) => `one line of at most ${limit.toLocaleString("en-US")} characters`;

/** An address the links are built on, as the reference page states it. */
const BASE =
  "an `http:` or `https:` address that ends with `/`, without a query, a fragment or a user";

/** The default of one of Pagestone's links in words: it is none once the name is set. */
const renamedOff = (setting: (typeof PAGESTONE_LINKS)[number]) =>
  `\`${String(DEFAULT_BRANDING[setting])}\`; none once \`branding.name\` is set to another name`;

/** What each setting allows, in words, and what it is without a value where its default is none. */
const ROWS: Readonly<Record<BrandingSetting, { allowed: string; unset?: string; path?: boolean }>> =
  {
    name: { allowed: lineOf(BRANDING_LIMITS.name) },
    docsUrl: { allowed: BASE, unset: renamedOff("docsUrl") },
    schemaBaseUrl: { allowed: BASE },
    icon: { allowed: "the path of a PNG file, not read yet", unset: "none", path: true },
    logo: { allowed: "the path of a PNG or JPEG file", unset: "none", path: true },
    support: { allowed: lineOf(BRANDING_LIMITS.line), unset: renamedOff("support") },
    pdfProducer: { allowed: lineOf(BRANDING_LIMITS.name), unset: "the name" },
    webhookUserAgent: {
      allowed: `${lineOf(BRANDING_LIMITS.line)} of visible ASCII`,
      unset: "the name, in ASCII",
    },
  };

/** The value of `setting` as it is used, or the message of the BrandingError that refuses it. */
function checked(setting: BrandingSetting, value: string): { value: string } | { wrong: string } {
  try {
    return { value: checkBrandingValue(setting, value) };
  } catch (error) {
    if (error instanceof BrandingError) return { wrong: error.message };
    throw error;
  }
}

/** The settings of the branding, in the order the reference page lists them. */
export const BRANDING_SETTINGS: readonly LineSetting[] = Object.freeze(
  keysOf(ROWS).map((name) => {
    const key = `branding.${name}`;
    // the producer and the User-Agent follow the name, and Pagestone's links are none under
    // another name: their default is no value of their own
    const own = FOLLOW_NAME.includes(name) || isPagestoneLink(name) ? null : DEFAULT_BRANDING[name];
    return Object.freeze({
      kind: "line",
      key,
      variable: variableOf(key),
      default: own,
      unset: ROWS[name].unset ?? "none",
      ...(isPagestoneLink(name) && { nameDefault: String(DEFAULT_BRANDING[name]) }),
      allowed: ROWS[name].allowed,
      maxLength: BRANDING_LENGTHS[name],
      off: (SWITCHABLE as readonly string[]).includes(name),
      ...(ROWS[name].path === true && { path: true }),
      docs: DOCS,
      check: (value: string) => checked(name, value),
    } satisfies LineSetting);
  }),
);

/** The variable of each setting. The value `none` switches a setting off where it can be. */
export const BRANDING_VARIABLES: Readonly<Record<BrandingSetting, string>> = Object.freeze(
  Object.fromEntries(keysOf(ROWS).map((name) => [name, variableOf(`branding.${name}`)])) as Record<
    BrandingSetting,
    string
  >,
);

/**
 * The branding of `all`, the checked values over the defaults: a value of null switches its
 * setting off, a key without a value takes its default. Checked values pass resolveBranding.
 */
export function brandingOf(all: Readonly<Record<string, SettingValue | undefined>>): Branding {
  const given: Record<string, string | null> = {};
  for (const name of keysOf(ROWS)) {
    const value = all[`branding.${name}`];
    // a checked line is text, or null where it is switched off
    if (typeof value === "string" || value === null) given[name] = value;
  }
  return resolveBranding(given);
}
