// The branding as settings: the name, links and texts people see in place of Pagestone's (decision
// 0002), each a line of text `branding.<name>` with the default of branding.ts and its rule there.
// settings.ts puts them into the table of every setting; brandingOf makes the branding the
// interfaces show from the checked values.
import {
  BRANDING_LIMITS,
  BrandingError,
  checkBrandingValue,
  DEFAULT_BRANDING,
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

/** What each setting allows, in words, and what it is without a value where its default is none. */
const ROWS: Readonly<Record<BrandingSetting, { allowed: string; unset?: string }>> = {
  name: { allowed: lineOf(BRANDING_LIMITS.name) },
  docsUrl: { allowed: BASE },
  schemaBaseUrl: { allowed: BASE },
  icon: { allowed: "the path of a PNG file", unset: "none" },
  logo: { allowed: "the path of a PNG or JPEG file", unset: "none" },
  support: { allowed: lineOf(BRANDING_LIMITS.line) },
  pdfProducer: { allowed: lineOf(BRANDING_LIMITS.name), unset: "the name" },
  webhookUserAgent: {
    allowed: `${lineOf(BRANDING_LIMITS.line)} of visible ASCII`,
    unset: "the name, in ASCII",
  },
};

/** The most characters of each setting, for the schema. */
const LENGTHS: Readonly<Record<BrandingSetting, number>> = {
  name: BRANDING_LIMITS.name,
  docsUrl: BRANDING_LIMITS.address,
  schemaBaseUrl: BRANDING_LIMITS.address,
  icon: BRANDING_LIMITS.address,
  logo: BRANDING_LIMITS.address,
  support: BRANDING_LIMITS.line,
  pdfProducer: BRANDING_LIMITS.name,
  webhookUserAgent: BRANDING_LIMITS.line,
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
    const literal = DEFAULT_BRANDING[name];
    // the producer and the User-Agent follow the name: their default is no value of their own
    const own = name === "pdfProducer" || name === "webhookUserAgent" ? null : literal;
    return Object.freeze({
      kind: "line",
      key,
      variable: variableOf(key),
      default: own,
      unset: ROWS[name].unset ?? "none",
      allowed: ROWS[name].allowed,
      maxLength: LENGTHS[name],
      off: (SWITCHABLE as readonly string[]).includes(name),
      docs: DOCS,
      check: (value: string) => checked(name, value),
    } satisfies LineSetting);
  }),
);

/** The environment variable of each setting. The value `none` switches a setting off where it can be. */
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
  const given = Object.fromEntries(
    keysOf(ROWS).flatMap((name) => {
      const value = all[`branding.${name}`];
      return value === undefined ? [] : [[name, value]];
    }),
  );
  return resolveBranding(given);
}
