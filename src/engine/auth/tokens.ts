// Static API tokens (#34): what a token entry of the configuration holds, how a token is made and
// hashed. The configuration's check (settings/check.ts), the
// REST server's sign-in and the command `token new` all use these rules, so an entry the command
// prints is one the server takes.
//
// A token is 32 random bytes in base64url. Nobody can guess one, so a fast hash is safe to keep
// in the configuration: a slow password hash would only cost time on every request.
import { createHash, randomBytes } from "node:crypto";
import { isPlainObject } from "../util/plain-object.ts";
import { UNPRINTABLE } from "../util/printable.ts";
import { GRANTS, isGrant, type Grant } from "./scopes.ts";

/** One token as the configuration holds it: its name, the hash of the token, what it grants. */
export interface TokenEntry {
  /** Unique; it names the caller. */
  readonly name: string;
  /**
   * The name that owns the caller's jobs and reports, its own without one: a new token that replaces
   * another gets that one's, so that nothing is lost.
   */
  readonly owner?: string;
  /** SHA-256 of the token, in base64url. */
  readonly sha256: string;
  readonly scopes: readonly Grant[];
  /** The last day the token is valid, `YYYY-MM-DD`, in UTC; none for a token without an end. */
  readonly expires?: string;
}

/** The random bytes of a token. */
const TOKEN_BYTES = 32;

/** The bytes of a SHA-256 hash. */
const HASH_BYTES = 32;

/** The longest name of a token: one short line in a log. */
export const TOKEN_NAME_LENGTH = 64;

/** A new token: 32 random bytes in base64url, 43 characters. */
export function newToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** The SHA-256 of a token as the server compares it: its raw bytes. */
export function tokenHash(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

/**
 * The bytes of an entry's `sha256`, or undefined when it is no base64url of 32 bytes as the
 * hash is written: one spelling per hash, so two entries cannot hold the same hash in two ways.
 */
export function hashBytes(sha256: string): Buffer | undefined {
  if (!/^[A-Za-z0-9_-]{43}$/.test(sha256)) return undefined;
  const bytes = Buffer.from(sha256, "base64url");
  return bytes.length === HASH_BYTES && bytes.toString("base64url") === sha256 ? bytes : undefined;
}

/** Whether `value` is a day of the calendar written `YYYY-MM-DD`. */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** Whether the token of `entry` is past its last day at `now`. */
export function isExpired(entry: TokenEntry, now: Date): boolean {
  if (entry.expires === undefined) return false;
  const end = new Date(`${entry.expires}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return now.getTime() >= end.getTime();
}

/** What is wrong with the name in `field`, or undefined for a good one. */
export function nameProblem(name: unknown, field: "name" | "owner" = "name"): string | undefined {
  const one = field === "name" ? "a name" : "an owner";
  if (typeof name !== "string" || name.trim() === "") return `has no ${field}.`;
  if (name !== name.trim()) return `has ${one} that starts or ends with a space.`;
  if (name.length > TOKEN_NAME_LENGTH || name !== name.replace(UNPRINTABLE, "")) {
    return `has ${one} that is not one printable line of at most ${String(TOKEN_NAME_LENGTH)} characters.`;
  }
  return undefined;
}

/** What is wrong with a list of scopes, or undefined for a good one. */
function scopesProblem(scopes: unknown): string | undefined {
  if (!Array.isArray(scopes)) return "has no list of scopes.";
  if (!scopes.every(isGrant)) {
    return `has a scope that is not one of ${GRANTS.join(", ")}.`;
  }
  return new Set(scopes).size === scopes.length ? undefined : "names a scope twice.";
}

/** What is wrong with a last day, or undefined for a good one or none. */
export function expiresProblem(expires: unknown): string | undefined {
  if (expires === undefined) return undefined;
  return typeof expires === "string" && isDay(expires)
    ? undefined
    : "has an expires that is no day written YYYY-MM-DD.";
}

/** The fields an entry may have. */
const FIELDS = new Set(["name", "owner", "sha256", "scopes", "expires"]);

/** What is wrong with one entry, or undefined for a good one. */
function entryProblem(entry: unknown): string | undefined {
  if (!isPlainObject(entry)) return "is not an object.";
  const unknown = Object.keys(entry).find((field) => !FIELDS.has(field));
  if (unknown !== undefined)
    return "has a field that is not name, owner, sha256, scopes or expires.";
  if (typeof entry.sha256 !== "string" || hashBytes(entry.sha256) === undefined) {
    return "has a sha256 that is no base64url of 32 bytes.";
  }
  return (
    nameProblem(entry.name) ??
    (entry.owner === undefined ? undefined : nameProblem(entry.owner, "owner")) ??
    scopesProblem(entry.scopes) ??
    expiresProblem(entry.expires)
  );
}

/**
 * The checked entries of `auth.tokens`, or the first problem: an entry that is not as TokenEntry
 * describes, or a name or a hash that two entries share. A problem names an entry by its place,
 * never by its hash.
 */
export function checkTokens(value: unknown): { tokens: TokenEntry[] } | { problem: string } {
  if (!Array.isArray(value)) return { problem: "is not a list of tokens." };
  const names = new Set<string>();
  const hashes = new Set<string>();
  for (const [index, entry] of value.entries()) {
    const place = `Token ${String(index + 1)}`;
    const problem = entryProblem(entry);
    if (problem !== undefined) return { problem: `${place} ${problem}` };
    const { name, sha256 } = entry as TokenEntry;
    if (names.has(name)) return { problem: `${place} has a name another token has.` };
    if (hashes.has(sha256)) return { problem: `${place} has the hash of another token.` };
    names.add(name);
    hashes.add(sha256);
  }
  return { tokens: value as TokenEntry[] };
}
