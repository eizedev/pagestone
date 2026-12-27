// How the REST server listens and where callers reach it: its port and address, whether it may go
// without sign-in, its public address, its start page, and how long it waits for a request and how
// many connections it holds. The table of every setting is
// settings.ts; the server uses these (src/server/start.ts).

/** How the REST server listens: its port and address, and whether it may go without sign-in. */
export interface ServerSettings {
  readonly port: number;
  readonly host: string;
  /**
   * Whether the server may listen on an address beyond loopback without sign-in: anyone who
   * reaches the address can then render reports with the server's time and memory.
   */
  readonly allowUnauthenticated: boolean;
  /**
   * Whether such a server may start while browser.sandbox is setuid: whoever reaches it can then
   * have a browser print that may run without the seccomp-bpf filter of system calls. The server
   * warns at its start and every hour (decision 0008).
   */
  readonly allowUnauthenticatedSetuid: boolean;
  /**
   * The address callers reach the server at, such as https://reports.example.com behind a proxy:
   * the links in its answers, the status address in a webhook, the resource of its OpenID Connect
   * sign-in and a Host the server takes. It may end in a path, for a proxy that serves the
   * server under one. Empty: the Host a request names, and a webhook names the path alone.
   */
  readonly publicUrl: string;
  /**
   * More host names a request's Host may name, besides the loopback names, the address the server
   * listens on and the host of publicUrl: such as a Compose or Kubernetes service name.
   */
  readonly allowedHosts: readonly string[];
  /** Whether `/` shows the start page, or answers 404. */
  readonly startPage: "on" | "off";
  /** Whether the start page of a server without sign-in offers the examples. */
  readonly examples: "on" | "off";
  /** How long a caller may take to send a request's headers, before the server answers 408. */
  readonly headersTimeoutMs: number;
  /** How long a caller may take to send a whole request, its body too, before the server answers 408. */
  readonly requestTimeoutMs: number;
  /** How long a caller may take nothing of its answer, before the server closes its connection. */
  readonly stallTimeoutMs: number;
  /** How many connections the server holds at once; it closes a new one past them at once. */
  readonly maxConnections: number;
}

/**
 * How the REST server listens without a setting: on loopback only, so nothing beyond the machine
 * reaches a server without sign-in, at 8080, the usual port of a web service besides 80 (#31).
 * Headers are small, so 15 s is plenty for them; 120 s lets the largest body limits.requestBytes
 * allows, 64 MiB, arrive at about 4.5 Mbit/s. 60 s without a byte taken is what web servers commonly
 * wait before they give a reader up. 1024 connections are far more than a proxy's pool,
 * and far fewer than the open files a process may have.
 */
export const SERVER_DEFAULTS: ServerSettings = {
  port: 8080,
  host: "127.0.0.1",
  allowUnauthenticated: false,
  allowUnauthenticatedSetuid: false,
  publicUrl: "",
  allowedHosts: [],
  startPage: "on",
  examples: "on",
  headersTimeoutMs: 15_000,
  requestTimeoutMs: 120_000,
  stallTimeoutMs: 60_000,
  maxConnections: 1024,
};

/** Where the time limits of a request and its answer and the cap on connections are explained. */
export const CONNECTIONS_DOCS = "reference/rest-api.md#connections";

/** Where the server's settings are explained. */
export const SERVER_DOCS = "reference/rest-api.md#where-it-listens";
