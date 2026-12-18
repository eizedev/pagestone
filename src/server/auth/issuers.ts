// Sign-in with an OpenID Connect issuer's access tokens (#35, docs/reference/tokens.md). A token
// with three dot-separated parts is read as a JWT; the issuer its `iss` names checks it, with only
// that issuer's keys, audience and scope mapping. The keys are read at start and every hour, each
// issuer on its own: one whose keys are not loaded yet answers `not-loaded`, while the others sign
// in. A token whose `kid` is not among the keys reads them again, at most once a minute per issuer,
// so made-up `kid` values cannot make the server ask the provider again and again. There is no
// revocation list: a token works until it expires.
import { createLocalJWKSet, decodeJwt, errors, jwtVerify, type JWTPayload } from "jose";
import type { Log } from "../log.ts";
import { readIssuerKeys } from "./discovery.ts";

/** One issuer of auth.issuers. */
export interface IssuerEntry {
  /** Matched exactly against a token's `iss`, a trailing slash included. */
  readonly issuer: string;
  /** Must be one of a token's `aud` values. */
  readonly audience: string;
  /** The values of one claim, mapped to scopes; a value the map does not name gives none. */
  readonly scopes: {
    readonly claim: string;
    readonly map: Readonly<Record<string, readonly string[]>>;
  };
}

/** The rules of the check and the timing of the reads. */
export const ISSUER_RULES = Object.freeze({
  /** No `none` and no HMAC, so a public key can never act as a shared secret. */
  algorithms: ["RS256", "PS256", "ES256", "EdDSA"],
  clockToleranceSec: 60,
  refreshMs: 3_600_000,
  unknownKeyMs: 60_000,
  /** How long until a failed read is tried again, and what Retry-After says meanwhile. */
  retryMs: 30_000,
});

/** What the check of a token found. */
export type Verdict =
  | {
      readonly kind: "signed-in";
      readonly issuer: string;
      readonly subject: string;
      readonly scopes: readonly string[];
    }
  /** Its issuer is configured, but its keys have not been read yet. */
  | { readonly kind: "not-loaded"; readonly issuer: string; readonly retryAfterSec: number }
  /** Not a token of a configured issuer, or one that fails a check: the caller does not learn which. */
  | { readonly kind: "refused" };

/** The issuers the server accepts tokens of. */
export interface Issuers {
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
  readonly log: Pick<Log, "write">;
  readonly now?: () => number;
}

/** One issuer as the server keeps it. */
interface State {
  readonly entry: IssuerEntry;
  keys: ReturnType<typeof createLocalJWKSet> | undefined;
  /** When its keys were last asked for, read or not. */
  readAt: number;
  reading: Promise<boolean> | undefined;
  timer: NodeJS.Timeout | undefined;
}

const REFUSED: Verdict = { kind: "refused" };

/** The scopes the values of a claim map to: an array's strings, or a text's space-separated words. */
export function scopesOf(value: unknown, map: IssuerEntry["scopes"]["map"]): string[] {
  const values = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? value.split(/\s+/)
      : [];
  const scopes = values.flatMap((item) => (Object.hasOwn(map, item) ? (map[item] ?? []) : []));
  return [...new Set(scopes)].sort();
}

/** The issuers of `entries`, each starting to read its keys now. */
export function startIssuers(entries: readonly IssuerEntry[], options: IssuerOptions): Issuers {
  const now = options.now ?? Date.now;
  const states = new Map<string, State>(
    entries.map((entry) => [
      entry.issuer,
      { entry, keys: undefined, readAt: 0, reading: undefined, timer: undefined },
    ]),
  );
  let closed = false;

  /** Reads the keys of `state` once at a time; true when they were read. */
  function read(state: State): Promise<boolean> {
    state.reading ??= readOnce(state).finally(() => {
      state.reading = undefined;
    });
    return state.reading;
  }

  async function readOnce(state: State): Promise<boolean> {
    state.readAt = now();
    clearTimeout(state.timer);
    const { issuer } = state.entry;
    try {
      const set = await readIssuerKeys(issuer, options.insecureLoopback);
      const first = state.keys === undefined;
      state.keys = createLocalJWKSet(set);
      if (first) {
        options.log.write("info", "issuer_loaded", "The issuer's keys are loaded.", {
          issuer,
          keys: set.keys.length,
        });
      }
      schedule(state, ISSUER_RULES.refreshMs);
      return true;
    } catch (error) {
      options.log.write(
        "warn",
        "issuer_unavailable",
        state.keys === undefined
          ? "The issuer's keys could not be read; its tokens get 503 until they are."
          : "The issuer's keys could not be read again; the keys read before stay in use.",
        { issuer, error: error instanceof Error ? error.message : String(error) },
        true,
      );
      schedule(state, ISSUER_RULES.retryMs);
      return false;
    }
  }

  function schedule(state: State, ms: number): void {
    if (closed) return;
    state.timer = setTimeout(() => void read(state), ms);
    state.timer.unref();
  }

  /** The claims of `token` when it passes every check with the keys of `state`. */
  async function check(state: State, token: string): Promise<JWTPayload> {
    const keys = state.keys;
    if (keys === undefined) throw new errors.JWKSNoMatchingKey();
    const { payload } = await jwtVerify(token, keys, {
      algorithms: [...ISSUER_RULES.algorithms],
      audience: state.entry.audience,
      clockTolerance: ISSUER_RULES.clockToleranceSec,
      currentDate: new Date(now()),
      issuer: state.entry.issuer,
      requiredClaims: ["exp", "sub"],
    });
    return payload;
  }

  /** The claims of `token`, after one more read of the keys when its `kid` is not among them. */
  async function checkWithRead(state: State, token: string): Promise<JWTPayload | undefined> {
    try {
      return await check(state, token);
    } catch (error) {
      const unknownKey = error instanceof errors.JWKSNoMatchingKey;
      if (!unknownKey || now() - state.readAt < ISSUER_RULES.unknownKeyMs) return undefined;
    }
    if (!(await read(state))) return undefined;
    try {
      return await check(state, token);
    } catch {
      return undefined;
    }
  }

  async function verify(token: string): Promise<Verdict> {
    let iss: unknown;
    try {
      iss = decodeJwt(token).iss;
    } catch {
      return REFUSED;
    }
    const state = typeof iss === "string" ? states.get(iss) : undefined;
    if (state === undefined) return REFUSED;
    if (state.keys === undefined) {
      return {
        kind: "not-loaded",
        issuer: state.entry.issuer,
        retryAfterSec: ISSUER_RULES.retryMs / 1000,
      };
    }
    const payload = await checkWithRead(state, token);
    if (payload === undefined || typeof payload.sub !== "string" || payload.sub === "") {
      return REFUSED;
    }
    const { claim, map } = state.entry.scopes;
    return {
      kind: "signed-in",
      issuer: state.entry.issuer,
      subject: payload.sub,
      scopes: scopesOf(payload[claim], map),
    };
  }

  for (const state of states.values()) void read(state);
  return {
    verify,
    notLoaded: () =>
      [...states.values()].filter((s) => s.keys === undefined).map((s) => s.entry.issuer),
    close() {
      closed = true;
      for (const state of states.values()) clearTimeout(state.timer);
    },
  };
}
