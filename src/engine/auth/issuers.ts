// OpenID Connect issuers (#35, docs/reference/tokens.md#openid-connect): what an entry of
// auth.issuers holds and its check. The REST server reads each issuer's keys and checks its access
// tokens (server/auth/issuers.ts); the configuration's check (settings/check.ts) and its schema
// (settings/schema.ts) use these rules, so the file an editor accepts is one the server takes.
import { isPlainObject } from "../util/plain-object.ts";
import { UNPRINTABLE } from "../util/printable.ts";
import { SCOPES, type Scope } from "./tokens.ts";

/** One issuer of auth.issuers. */
export interface IssuerEntry {
  /** Matched exactly against a token's `iss`, a trailing slash included. */
  readonly issuer: string;
  /**
   * One value, or a list of values, of which a token's `aud` must hold one. Optional when
   * server.publicUrl is set: a token for the MCP resource then signs in too.
   */
  readonly audience?: string | readonly string[];
  /** The values of one claim, mapped to scopes; a value the map does not name gives none. */
  readonly scopes: {
    readonly claim: string;
    readonly map: Readonly<Record<string, readonly Scope[]>>;
  };
}

/** The limits of auth.issuers: each issuer is read at the start and every hour. */
export const ISSUER_LIMITS = Object.freeze({
  issuers: 10,
  issuerLength: 2048,
  textLength: 256,
  mapValues: 100,
  audiences: 10,
});

/** Whether `value` is one printable line of 1 to `max` characters. */
const isLine = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value !== "" &&
  value.length <= max &&
  value === value.replace(UNPRINTABLE, "");

/** What is wrong with an issuer's address, or undefined: an absolute http or https address. */
function issuerProblem(issuer: unknown): string | undefined {
  if (!isLine(issuer, ISSUER_LIMITS.issuerLength)) return "has no issuer.";
  let url: URL;
  try {
    url = new URL(issuer);
  } catch {
    return "has an issuer that is no absolute address.";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return "has an issuer that is no http or https address.";
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") {
    return "has an issuer with a user name, a password, a query or a fragment.";
  }
  return undefined;
}

/** What is wrong with the mapping of claim values to scopes, or undefined for a good one. */
function scopesProblem(scopes: unknown): string | undefined {
  if (!isPlainObject(scopes)) return "has no scopes object with claim and map.";
  if (Object.keys(scopes).some((field) => field !== "claim" && field !== "map")) {
    return "has a field in scopes that is not claim or map.";
  }
  if (!isLine(scopes.claim, ISSUER_LIMITS.textLength)) return "has no claim in scopes.";
  const { map } = scopes;
  if (!isPlainObject(map) || Object.keys(map).length > ISSUER_LIMITS.mapValues) {
    return `has no map in scopes, or one of more than ${String(ISSUER_LIMITS.mapValues)} values.`;
  }
  const known = new Set<string>(SCOPES);
  for (const granted of Object.values(map)) {
    const good =
      Array.isArray(granted) &&
      granted.every((scope) => typeof scope === "string" && known.has(scope)) &&
      new Set(granted).size === granted.length;
    if (!good) return `maps a value to something other than a list of ${SCOPES.join(", ")}.`;
  }
  return undefined;
}

/** Whether `audience` is one line, or a list of 1 to ISSUER_LIMITS.audiences different lines. */
function isAudience(audience: unknown): boolean {
  if (!Array.isArray(audience)) return isLine(audience, ISSUER_LIMITS.textLength);
  return (
    audience.length > 0 &&
    audience.length <= ISSUER_LIMITS.audiences &&
    audience.every((value) => isLine(value, ISSUER_LIMITS.textLength)) &&
    new Set(audience).size === audience.length
  );
}

/** The fields an entry may have. */
const FIELDS = new Set(["issuer", "audience", "scopes"]);

/** What is wrong with one entry, or undefined for a good one. */
function entryProblem(entry: unknown): string | undefined {
  if (!isPlainObject(entry)) return "is not an object.";
  if (Object.keys(entry).some((field) => !FIELDS.has(field))) {
    return "has a field that is not issuer, audience or scopes.";
  }
  if (entry.audience !== undefined && !isAudience(entry.audience)) {
    return `has an audience that is not one line or a list of up to ${String(ISSUER_LIMITS.audiences)} different lines.`;
  }
  return issuerProblem(entry.issuer) ?? scopesProblem(entry.scopes);
}

/**
 * The checked entries of `auth.issuers`, or the first problem: an entry that is not as
 * IssuerEntry describes, an issuer two entries share, or more issuers than the limit.
 */
export function checkIssuers(value: unknown): { issuers: IssuerEntry[] } | { problem: string } {
  if (!Array.isArray(value)) return { problem: "is not a list of issuers." };
  if (value.length > ISSUER_LIMITS.issuers) {
    return { problem: `lists more than ${String(ISSUER_LIMITS.issuers)} issuers.` };
  }
  const seen = new Set<string>();
  for (const [index, entry] of value.entries()) {
    const place = `Issuer ${String(index + 1)}`;
    const problem = entryProblem(entry);
    if (problem !== undefined) return { problem: `${place} ${problem}` };
    const { issuer } = entry as IssuerEntry;
    if (seen.has(issuer)) return { problem: `${place} names an issuer another entry names.` };
    seen.add(issuer);
  }
  return { issuers: value as IssuerEntry[] };
}
