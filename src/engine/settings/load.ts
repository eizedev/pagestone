// Where the settings come from, for every interface: the configuration file, then the PAGESTONE_
// variables, each checked on its own (check.ts). An environment variable wins over the file, so one
// setting can be changed for one container without editing the file. The file is JSON; its schema
// is config-1.json (schema.ts), published with the other schemas.
import { dirname, resolve } from "node:path";
import { NotRegularFileError, readAtMost } from "../util/read-file.ts";
import { settingsFromEnvironment, settingsFromObject, type SettingsLayer } from "./check.ts";

/** The variable that names the configuration file when no file is given. */
export const CONFIG_VARIABLE = "PAGESTONE_CONFIG";

/** The most bytes of a configuration file: room for far more than every setting. */
export const CONFIG_BYTES = 1024 * 1024;

/** The problem of a file that cannot be opened or read. */
function unreadable(error: unknown): { problem: string } {
  const code = (error as NodeJS.ErrnoException).code;
  return { problem: code === "ENOENT" ? "The file does not exist." : "The file cannot be read." };
}

/**
 * A file's text, or a problem. Only a regular file is read, at most CONFIG_BYTES (readAtMost), so
 * a pipe or a device never holds the start up.
 */
async function readConfig(file: string): Promise<{ text: string } | { problem: string }> {
  let bytes: Uint8Array;
  try {
    bytes = await readAtMost(file, CONFIG_BYTES + 1);
  } catch (error) {
    return error instanceof NotRegularFileError
      ? { problem: "The file is not a regular file." }
      : unreadable(error);
  }
  if (bytes.length > CONFIG_BYTES) {
    return { problem: `The file has more than ${String(CONFIG_BYTES)} bytes.` };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { problem: "The file cannot be read as UTF-8 text." };
  }
}

/**
 * The settings of the configuration file `file`, parsed as JSON and checked; a relative path in it
 * counts from the file's folder, as `file` names it, without following a link.
 */
export async function settingsFromFile(file: string): Promise<SettingsLayer> {
  const read = await readConfig(file);
  if ("problem" in read) return { values: {}, problems: [{ source: file, message: read.problem }] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(read.text);
  } catch {
    return { values: {}, problems: [{ source: file, message: "The file is not valid JSON." }] };
  }
  return settingsFromObject(parsed, file, dirname(resolve(file)));
}

/**
 * The sources of the settings in the order they apply: the configuration file, if `file` or
 * PAGESTONE_CONFIG names one, then the environment, which wins. resolveSettings (check.ts) lays
 * them over the defaults; an empty PAGESTONE_CONFIG counts as not set.
 */
export async function readSettings(
  env: NodeJS.ProcessEnv,
  file?: string,
): Promise<SettingsLayer[]> {
  const named = file ?? (env[CONFIG_VARIABLE]?.trim() || undefined);
  const fromFile = named === undefined ? [] : [await settingsFromFile(named)];
  return [...fromFile, settingsFromEnvironment(env)];
}
