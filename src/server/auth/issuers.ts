// Sign-in with an OpenID Connect issuer's access tokens (#35, docs/reference/tokens.md). A token
// with three dot-separated parts is read as a JWT; the issuer its `iss` names checks it, with only
// that issuer's keys, audience and scope mapping. The keys are read at start and every hour, each
// issuer on its own: one whose keys are not loaded yet answers `not-loaded`, while the others sign
// in. A token whose `kid` is not among the keys reads them again, at most once a minute per issuer,
// so made-up `kid` values cannot make the server ask the provider again and again. There is no
// revocation list: a token works until it expires.
import { createLocalJWKSet, decodeJwt, errors, jwtVerify, type JWTPayload } from "jose";
import { printableName, scopesOf, type IssuerEntry, type Scope } from "../../engine/index.ts";
import type { Log } from "../log.ts";
import { readIssuerKeys } from "./discovery.ts";
import { reasonOf, type AuthReason } from "./refusal.ts";

/** The rules of the check and the timing of the reads. */
const ISSUER_RULES = Object.freeze({
  /** No `none` and no HMAC, so a public key can never act as a shared secret. */
  algorithms: ["RS256", "PS256", "ES256", "EdDSA"],
  clockToleranceSec: 60,
  refreshMs: 3_600_000,
  unknownKeyMs: 60_000,
  /** How long until a failed read is tried again, and what Retry-After says meanwhile. */
  retryMs: 30_000,
});

/** What the check of a token found. */
type Verdict =
  | {
      readonly kind: "signed-in";
      readonly issuer: string;
      readonly subject: string;
      /** The user name to show, where the token has one. */
      readonly username: string | undefined;
      readonly scopes: ReadonlySet<Scope>;
    }
  /** Its issuer is configured, but its keys have not been read yet. */
  | { readonly kind: "not-loaded"; readonly issuer: string; readonly retryAfterSec: number }
  /**
   * Not a token of a configured issuer, or one that fails a check: only the log learns which, with
   * the `issuer` it was checked against, as the configuration writes it.
   */
  | {
      readonly kind: "refused";
      readonly reason: AuthReason;
      readonly issuer?: string;
    };

/** The issuers the server accepts tokens of. */
export interface Issuers {
  /** How many are configured. */
  readonly size: number;
  /** Starts reading each issuer's keys; the server calls it once it listens. */
  start(): void;
  verify(token: string): Promise<Verdict>;
  /** The configured issuers whose keys are not loaded, in the order of the configuration. */
  notLoaded(): string[];
  /** Stops the reads; the server calls it when it stops. */
  close(): void;
}

/** Whether `token` is read as a JWT: three parts separated by dots. */
export const isJwt = (token: string) => token.split(".").length === 3;

/** How the issuers are read; tests set `now`. */
export interface IssuerOptions {
  /** Plain http to a loopback address, for a test issuer only. */
  readonly insecureLoopback: boolean;
  /** The MCP resource (RFC 9728) a token's aud may name besides the entry's audience. */
  readonly resource?: string | undefined;
  readonly log: Pick<Log, "write">;
  readonly now?: () => number;
}

/** One issuer as the server keeps it: its entry, its keys once read, and when it reads them. */
class Issuer {
  readonly entry: IssuerEntry;
  keys: ReturnType<typeof createLocalJWKSet> | undefined;
  readonly #options: IssuerOptions;
  readonly #now: () => number;
  /** When its keys were last asked for, read or not. */
  #readAt = 0;
  #reading: Promise<boolean> | undefined;
  #timer: NodeJS.Timeout | undefined;
  #closed = false;
  /** The values of which a token's aud must hold one: the entry's audience and the resource. */
  readonly #audiences: string[];

  constructor(entry: IssuerEntry, options: IssuerOptions) {
    this.entry = entry;
    this.#options = options;
    this.#now = options.now ?? Date.now;
    const { audience = [] } = entry;
    this.#audiences = [
      ...(typeof audience === "string" ? [audience] : audience),
      ...(options.resource === undefined ? [] : [options.resource]),
    ];
  }

  /** Reads its keys, once at a time; true when they were read. */
  read(): Promise<boolean> {
    this.#reading ??= this.#readOnce().finally(() => {
      this.#reading = undefined;
    });
    return this.#reading;
  }

  /** Stops its reads. */
  close(): void {
    this.#closed = true;
    clearTimeout(this.#timer);
  }

  async #readOnce(): Promise<boolean> {
    this.#readAt = this.#now();
    clearTimeout(this.#timer);
    const { issuer } = this.entry;
    const { log, insecureLoopback } = this.#options;
    try {
      const set = await readIssuerKeys(issuer, insecureLoopback);
      if (this.keys === undefined) {
        log.write("info", "issuer_loaded", "The issuer's keys are loaded.", {
          issuer,
          keys: set.keys.length,
        });
      }
      this.keys = createLocalJWKSet(set);
      this.#schedule(ISSUER_RULES.refreshMs);
      return true;
    } catch (error) {
      log.write(
        "warn",
        "issuer_unavailable",
        this.keys === undefined
          ? "The issuer's keys could not be read; its tokens get 503 until they are."
          : "The issuer's keys could not be read again; the keys read before stay in use.",
        { issuer, error: error instanceof Error ? error.message : String(error) },
        true,
      );
      this.#schedule(ISSUER_RULES.retryMs);
      return false;
    }
  }

  #schedule(ms: number): void {
    if (this.#closed) return;
    this.#timer = setTimeout(() => void this.read(), ms);
    this.#timer.unref();
  }

  /** The claims of `token` when it passes every check with its keys. */
  async #check(token: string): Promise<JWTPayload> {
    if (this.keys === undefined) throw new errors.JWKSNoMatchingKey();
    const { payload } = await jwtVerify(token, this.keys, {
      algorithms: [...ISSUER_RULES.algorithms],
      audience: this.#audiences,
      clockTolerance: ISSUER_RULES.clockToleranceSec,
      currentDate: new Date(this.#now()),
      issuer: this.entry.issuer,
      requiredClaims: ["exp", "sub"],
    });
    return payload;
  }

  /**
   * The claims of `token`, or why it fails a check. A `kid` not among the keys makes it read them
   * once more, at most once per ISSUER_RULES.unknownKeyMs.
   */
  async claimsOf(token: string): Promise<JWTPayload | AuthReason> {
    try {
      return await this.#check(token);
    } catch (error) {
      const unknownKey = error instanceof errors.JWKSNoMatchingKey;
      if (!unknownKey || this.#now() - this.#readAt < ISSUER_RULES.unknownKeyMs) {
        return reasonOf(error);
      }
    }
    if (!(await this.read())) return "unknown_key";
    return this.#check(token).catch(reasonOf);
  }
}

/** The scopes the values of a claim map to: an array's strings, or a text's space-separated words. */
function claimedScopes(value: unknown, map: IssuerEntry["scopes"]["map"]): Set<Scope> {
  const values = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value.split(/\s+/)
      : [];
  return scopesOf(values.flatMap((item) => (Object.hasOwn(map, item) ? (map[item] ?? []) : [])));
}

/** The user name in `claims`, short and printable, where the issuer gives one (OpenID Connect Core 5.1). */
function usernameOf({ preferred_username: name }: JWTPayload): string | undefined {
  const shown = typeof name === "string" ? printableName(name.trim()) : "";
  return shown === "" ? undefined : shown;
}

/** The issuer `token` names, if it is a configured one, else why not: the name only picks the issuer. */
function issuerOf(token: string, issuers: ReadonlyMap<string, Issuer>): Issuer | AuthReason {
  let iss: unknown;
  try {
    iss = decodeJwt(token).iss;
  } catch {
    return "malformed";
  }
  return (typeof iss === "string" ? issuers.get(iss) : undefined) ?? "unknown_issuer";
}

/** What the check of `token` finds, with the keys of the issuer it names. */
async function verdictOf(token: string, issuers: ReadonlyMap<string, Issuer>): Promise<Verdict> {
  const issuer = issuerOf(token, issuers);
  if (typeof issuer === "string") return { kind: "refused", reason: issuer };
  const { entry } = issuer;
  if (issuer.keys === undefined) {
    return { kind: "not-loaded", issuer: entry.issuer, retryAfterSec: ISSUER_RULES.retryMs / 1000 };
  }
  const refused = (reason: AuthReason): Verdict => ({
    kind: "refused",
    reason,
    issuer: entry.issuer,
  });
  const claims = await issuer.claimsOf(token);
  if (typeof claims === "string") return refused(claims);
  if (typeof claims.sub !== "string" || claims.sub === "") return refused("claims");
  const { claim, map } = entry.scopes;
  return {
    kind: "signed-in",
    issuer: entry.issuer,
    subject: claims.sub,
    username: usernameOf(claims),
    scopes: claimedScopes(claims[claim], map),
  };
}

/** The issuers of `entries`, which read their keys once started. */
export function issuersOf(entries: readonly IssuerEntry[], options: IssuerOptions): Issuers {
  const issuers = new Map(entries.map((entry) => [entry.issuer, new Issuer(entry, options)]));
  return {
    size: issuers.size,
    start() {
      for (const issuer of issuers.values()) void issuer.read();
    },
    verify: (token) => verdictOf(token, issuers),
    notLoaded: () =>
      [...issuers.values()].filter((i) => i.keys === undefined).map((i) => i.entry.issuer),
    close() {
      for (const issuer of issuers.values()) issuer.close();
    },
  };
}
