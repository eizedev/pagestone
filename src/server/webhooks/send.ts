// One attempt to deliver a webhook (#36): a POST over https that may reach only public addresses.
// The address is checked where the socket gets it: in the connection's own DNS lookup, so a name
// that answers differently the second time (DNS rebinding) cannot pass; an IP address in the URL
// before the request; and the socket's remote address once more after it connects. No redirect is
// followed. Only the receiver's status counts: the attempt ends with its headers, unread. The
// lookup is the system's (dns.lookup, which reads /etc/hosts as every other connection does), on
// the libuv thread pool; at most MAX_LOOKUPS of them run at once (#348).
import { request as httpsRequest, type RequestOptions } from "node:https";
import type { ClientRequest, IncomingMessage } from "node:http";
import { isIP, type LookupFunction } from "node:net";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { reachable } from "./address.ts";

/** How an attempt ended: delivered, worth another attempt, or failed for good. */
export interface Attempt {
  readonly outcome: "delivered" | "retry" | "failed";
  /** The receiver's HTTP status, where it answered. */
  readonly status?: number;
  /** Why it was not delivered, in words a caller may read: never what the host resolved to. */
  readonly reason?: string;
  /** The system code of a failed connection, for the log. */
  readonly code?: string;
}

/** How an attempt reaches the network: Node's, or a test's stand-ins. */
export interface SendMeans {
  readonly lookup?: typeof dnsLookup;
  readonly request?: (
    url: URL,
    options: RequestOptions,
    answer: (response: IncomingMessage) => void,
  ) => ClientRequest;
  /** Whether an address may be connected to; a test reaches its own receiver on loopback. */
  readonly allowed?: (address: string) => boolean;
  readonly connectMs?: number;
  readonly totalMs?: number;
}

/** An attempt has 5 s to connect, and 10 s in all. */
const CONNECT_MS = 5000;
const TOTAL_MS = 10_000;

/** The code of a connection to an address a webhook never reaches. */
const REFUSED = "WEBHOOK_REFUSED_ADDRESS";

const refusedAttempt: Attempt = {
  outcome: "failed",
  reason:
    "the host cannot be reached: its name is not known, or a webhook never reaches its address",
  code: REFUSED,
};

/** An attempt the server's stop ended. */
const stopped: Attempt = { outcome: "failed", reason: "the server stopped" };

/** The code of an attempt whose lookup did not start: MAX_LOOKUPS run already. */
const LOOKUP_BUSY = "WEBHOOK_LOOKUP_BUSY";

/**
 * How many webhook lookups may run at once. dns.lookup takes a thread of the libuv pool, 4 by
 * default, which file access and the other lookups of the process share, and holds it until the
 * resolver answers, past an attempt's time limit. Half the pool leaves the rest free however slow
 * the receivers' DNS is.
 */
const MAX_LOOKUPS = 2;

/** The webhook lookups that run, the process's: the pool is the process's too. */
let lookups = 0;

/** An error that marks a refused address, as the lookup and the socket check give it. */
function refusal(): NodeJS.ErrnoException {
  return Object.assign(new Error("refused address"), { code: REFUSED });
}

/** A lookup that refuses a name when any of its addresses is one a webhook never reaches. */
function guardedLookup(
  lookup: typeof dnsLookup,
  allowed: (address: string) => boolean,
): LookupFunction {
  return (hostname, options, callback) => {
    if (lookups >= MAX_LOOKUPS) {
      callback(Object.assign(new Error("lookups busy"), { code: LOOKUP_BUSY }), "", 0);
      return;
    }
    lookups += 1;
    lookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
      // the thread is free once the resolver answered, whether or not the attempt still waits
      lookups -= 1;
      if (error) {
        callback(error, "", 0);
        return;
      }
      if (addresses.length === 0 || !addresses.every(({ address }) => allowed(address))) {
        callback(refusal(), "", 0);
        return;
      }
      const first = addresses[0] as LookupAddress;
      if (options.all === true)
        (callback as (e: null, a: LookupAddress[]) => void)(null, addresses);
      else callback(null, first.address, first.family);
    });
  };
}

/** What the receiver's status means for the delivery. */
function answered(status: number): Attempt {
  if (status >= 200 && status < 300) return { outcome: "delivered", status };
  const reason = `the receiver answered ${String(status)}`;
  if (status === 429 || status >= 500) return { outcome: "retry", status, reason };
  if (status >= 300 && status < 400) {
    return { outcome: "failed", status, reason: `${reason}; a webhook follows no redirect` };
  }
  return { outcome: "failed", status, reason };
}

/** The lookup's answers that the name has no address: final, and in a refused address's words. */
const NO_NAME: ReadonlySet<string> = new Set(["ENOTFOUND", "ENODATA", "EAI_FAIL", "EAI_NODATA"]);

/** The words for a failed connection, by its system code. */
function failed(code: string | undefined): Attempt {
  // a name that does not exist fails as a refused one does, in the same words, so the status
  // tells a caller nothing of the server's own DNS: whether an internal name exists
  if (code === REFUSED || (code !== undefined && NO_NAME.has(code))) {
    return { ...refusedAttempt, code };
  }
  const known: Readonly<Record<string, string>> = {
    EAI_AGAIN: "the host name cannot be looked up now",
    [LOOKUP_BUSY]: "the host name cannot be looked up now",
    ECONNREFUSED: "the connection was refused",
    ECONNRESET: "the connection was reset",
    ETIMEDOUT: "the receiver did not answer in time",
  };
  const certificate = code !== undefined && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/.test(code);
  const reason =
    (code !== undefined && Object.hasOwn(known, code) ? known[code] : undefined) ??
    (certificate ? "the receiver's certificate is not trusted" : "the connection failed");
  return { outcome: "retry", reason, ...(code === undefined ? {} : { code: code.slice(0, 64) }) };
}

/**
 * Watches `req` until `finish`: its time limits, the address its socket reached, its errors and
 * the server's stop. Returns what clears its timers.
 */
function watch(
  req: ClientRequest,
  {
    means,
    allowed,
    signal,
  }: { means: SendMeans; allowed: (address: string) => boolean; signal: AbortSignal | undefined },
  finish: (attempt: Attempt) => void,
): () => void {
  const timeout = () => {
    finish(failed("ETIMEDOUT"));
  };
  const timers = [setTimeout(timeout, means.totalMs ?? TOTAL_MS)];
  req.on("socket", (socket) => {
    const connecting = setTimeout(timeout, means.connectMs ?? CONNECT_MS);
    timers.push(connecting);
    socket.once("connect", () => {
      clearTimeout(connecting);
      // the address the socket reached, checked once more after the lookup's check
      if (!allowed(socket.remoteAddress ?? "")) finish(refusedAttempt);
    });
  });
  req.on("error", (error: NodeJS.ErrnoException) => {
    finish(failed(error.code));
  });
  const onStop = () => {
    finish(stopped);
  };
  signal?.addEventListener("abort", onStop, { once: true });
  return () => {
    for (const timer of timers) clearTimeout(timer);
    // the signal outlives the attempt: it is the server's, for every attempt
    signal?.removeEventListener("abort", onStop);
  };
}

/**
 * Sends `body` to `url` with `headers` once, and says how it ended; `signal` ends it early. It
 * never throws: every failure is an Attempt.
 */
export function send(
  url: URL,
  headers: Readonly<Record<string, string>>,
  body: string,
  means: SendMeans = {},
  signal?: AbortSignal,
): Promise<Attempt> {
  const allowed = means.allowed ?? reachable;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0 && !allowed(host)) return Promise.resolve(refusedAttempt);
  if (signal?.aborted === true) return Promise.resolve(stopped);
  const options: RequestOptions = {
    method: "POST",
    headers: { ...headers, "content-length": String(Buffer.byteLength(body)) },
    lookup: guardedLookup(means.lookup ?? dnsLookup, allowed),
    // an agent of its own, not the global one: with NODE_USE_ENV_PROXY that would send the
    // attempt to a proxy, past the lookup's and the socket's checks
    agent: false,
  };
  return new Promise((resolve) => {
    let settled = false;
    let clear = () => undefined as unknown;
    const finish = (attempt: Attempt) => {
      if (settled) return;
      settled = true;
      clear();
      req.destroy();
      resolve(attempt);
    };
    let req: ClientRequest;
    try {
      req = (means.request ?? httpsRequest)(url, options, (response) => {
        // the status is all that counts: the body is dropped with the request
        finish(answered(response.statusCode ?? 0));
      });
    } catch (error) {
      // a header Node refuses, such as a User-Agent the operator set with a line break
      resolve(failed((error as NodeJS.ErrnoException).code));
      return;
    }
    clear = watch(req, { means, allowed, signal }, finish);
    req.end(body);
  });
}
