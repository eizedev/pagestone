// What the REST server logs, and how (docs/reference/operations.md): its level, its format and
// whether a request's line names the client's address. The table of every setting is settings.ts;
// the server's log uses these (src/server/log.ts).

/** The levels of `log.level`, least to most severe; `off` writes nothing. */
export const LOG_LEVELS = Object.freeze(["debug", "info", "warn", "error", "off"] as const);

/** The formats of `log.format`: `auto` is text on a terminal and JSON otherwise. */
export const LOG_FORMATS = Object.freeze(["auto", "text", "json"] as const);

/** The values of `log.address`: whether a request's line names the client's address. */
export const LOG_ADDRESS = Object.freeze(["on", "off"] as const);

/** What the REST server logs, and how (docs/reference/operations.md). */
export interface LogSettings {
  readonly level: (typeof LOG_LEVELS)[number];
  readonly format: (typeof LOG_FORMATS)[number];
  readonly address: (typeof LOG_ADDRESS)[number];
}

/**
 * The log of a server that sets none: every request and change at `info`, as text on a terminal
 * and JSON otherwise, the same settings and defaults as pivotkit's, so one collector reads both.
 */
export const LOG_DEFAULTS: LogSettings = { level: "info", format: "auto", address: "on" };

/** Where the log's settings are explained. */
export const LOG_DOCS = "reference/operations.md#settings";
