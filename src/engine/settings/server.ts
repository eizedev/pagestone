// How the REST server listens and where callers reach it: its port and address, whether it may go
// without sign-in, its public address and its start page. The table of every setting is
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
}

/**
 * How the REST server listens without a setting: on loopback only, so nothing beyond the machine
 * reaches a server without sign-in, at 8080, the usual port of a web service besides 80 (#31).
 */
export const SERVER_DEFAULTS: ServerSettings = {
  port: 8080,
  host: "127.0.0.1",
  allowUnauthenticated: false,
  publicUrl: "",
  allowedHosts: [],
  startPage: "on",
};

/** Where the server's settings are explained. */
export const SERVER_DOCS = "reference/rest-api.md#where-it-listens";
