// The server's log: one line per event on standard error, never a file, so standard output stays
// free for the command line's PDF and for MCP over stdio. The format is pivotkit's
// (docs/reference/operations.md), so one collector reads both: JSON, or text as key=value pairs
// (logfmt, in the style of Go's slog TextHandler) for a person at a terminal, with the same fields.
// What a line may hold is the caller's business to keep small: requests.ts writes the lines of a
// request, start.ts those of the server's start and stop.
import { packageVersion, type LogSettings } from "../engine/index.ts";
import { UNPRINTABLE } from "../engine/util/printable.ts";

/** The level of a line, least to most severe. */
export type Level = "debug" | "info" | "warn" | "error";

/** The RFC 5424 severity of each level, as syslog and GELF number them. */
const SEVERITY: Readonly<Record<Level, number>> = { debug: 7, info: 6, warn: 4, error: 3 };

/** Each level's rank: a line is written when its rank reaches the setting's. */
const RANK: Readonly<Record<LogSettings["level"], number>> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  off: 4,
};

/**
 * The program: the command that starts the server, and the name every line gives as `service`,
 * not the operator's branding.
 */
export const SERVICE = "pagestone-server";

/** A field's value: a text, a number or a yes or no; undefined leaves the field out. */
type FieldValue = string | number | boolean | undefined;

/** The fields a line adds to those every line has. */
export type Fields = Readonly<Record<string, FieldValue>>;

/** Where the lines go: standard error, or a test's. */
export interface LogStream {
  write(text: string): unknown;
  /** Whether a person reads it at a terminal, which `log.format` `auto` asks. */
  readonly isTTY?: boolean | undefined;
}

/** The log a server writes to. */
export interface Log {
  /** The format it writes, as `auto` resolved it. */
  readonly format: "text" | "json";
  /** Whether a line of `level` is written. */
  enabled(level: Level): boolean;
  /**
   * Writes one line of `level` when the setting lets it through, or with `always` at every level
   * but `off`. An `always` line is one of the server itself, so it also repeats `msg` as `message`.
   */
  write(level: Level, event: string, msg: string, fields?: Fields, always?: boolean): void;
}

/** The events of the server's own life, which repeat `msg` as `message` as an `always` line does. */
const LIFE_EVENTS = new Set(["started", "ready", "not_ready", "stopped"]);

/** The fields the text format leaves out: the same on every line, meant for a collector, or `msg` again. */
const TEXT_LEFT_OUT = new Set(["severity", "service", "version", "traceId", "message"]);

/** The most characters of a text on a line: an error's message at debug can be of any length. */
const TEXT_LIMIT = 500;

/** A text without what would split the line, act on a terminal or turn it around, cut to TEXT_LIMIT. */
const plain = (text: string) => text.replace(UNPRINTABLE, "").slice(0, TEXT_LIMIT);

/** A value as the text format writes it: quoted with JSON's escapes when it is empty or holds a space, `=`, a quote or a backslash. */
function textValue(value: string | number | boolean): string {
  if (typeof value !== "string") return String(value);
  const text = plain(value);
  return text === "" || /[\s="\\]/.test(text) ? JSON.stringify(text) : text;
}

/** One line of the text format: the fields as key=value pairs, `version` only where `keep` says. */
function textLine(fields: Fields, keep: boolean): string {
  return Object.entries(fields)
    .filter(
      ([key, value]) =>
        value !== undefined && (!TEXT_LEFT_OUT.has(key) || (keep && key === "version")),
    )
    .map(([key, value]) => `${key}=${textValue(value as string | number | boolean)}`)
    .join(" ");
}

/** One line of the JSON format: every text without control and formatting characters. */
function jsonLine(fields: Fields): string {
  return JSON.stringify(fields, (_key, value: unknown) =>
    typeof value === "string" ? plain(value) : value,
  );
}

/** The format `format` resolves to on `stream`: `auto` is text on a terminal, JSON otherwise. */
export const formatOn = (format: LogSettings["format"], stream: LogStream): "text" | "json" =>
  format === "auto" ? (stream.isTTY === true ? "text" : "json") : format;

/**
 * The log of `settings` on `stream`. `auto` writes text when the stream is a terminal and JSON
 * otherwise. `clock` is for tests.
 */
export function createLog(
  settings: Pick<LogSettings, "level" | "format">,
  stream: LogStream,
  clock: () => Date = () => new Date(),
): Log {
  const format = formatOn(settings.format, stream);
  const version = packageVersion();
  const enabled = (level: Level) => RANK[level] >= RANK[settings.level];
  return {
    format,
    enabled,
    write(level, event, msg, fields = {}, always = false) {
      if (settings.level === "off" || !(always || enabled(level))) return;
      const line: Fields = {
        time: clock().toISOString(),
        level,
        severity: SEVERITY[level],
        event,
        msg,
        service: SERVICE,
        version,
        // `msg` again, as pivotkit writes it on the lines of the server itself, for collectors that
        // read `message`; a request's lines have `msg` only
        message: LIFE_EVENTS.has(event) || always ? msg : undefined,
        ...fields,
      };
      // the version on a text line only where it is news: the line that says the server started
      stream.write(`${format === "json" ? jsonLine(line) : textLine(line, event === "started")}\n`);
    },
  };
}
