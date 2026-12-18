// Where the settings come from, for every interface: the configuration file, then the PAGESTONE_
// variables, each checked on its own (check.ts). An environment variable wins over the file, so one
// setting can be changed for one container without editing the file. The file is JSON; its schema
// is config-1.json (schema.ts), published with the other schemas.
import { open, stat } from "node:fs/promises";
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
 * A file's text, or a problem. Only a regular file is opened, so a pipe or a device never holds
 * the start up, and it is read from the handle that was checked, at most CONFIG_BYTES.
 */
async function readConfig(file: string): Promise<{ text: string } | { problem: string }> {
  const NOT_REGULAR = { problem: "The file is not a regular file." };
  try {
    if (!(await stat(file)).isFile()) return NOT_REGULAR;
  } catch (error) {
    return unreadable(error);
  }
  let handle;
  try {
    handle = await open(file, "r");
  } catch (error) {
    return unreadable(error);
  }
  try {
    if (!(await handle.stat()).isFile()) return NOT_REGULAR;
    const buffer = new Uint8Array(CONFIG_BYTES + 1);
    // a read may return fewer bytes than asked, so read until the end or past the limit
    let bytesRead = 0;
    for (let got = -1; got !== 0 && bytesRead < buffer.length; bytesRead += got) {
      ({ bytesRead: got } = await handle.read(buffer, bytesRead, buffer.length - bytesRead, null));
    }
    if (bytesRead > CONFIG_BYTES) {
      return { problem: `The file has more than ${String(CONFIG_BYTES)} bytes.` };
    }
    return {
      text: new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytesRead)),
    };
  } catch {
    return { problem: "The file cannot be read as UTF-8 text." };
  } finally {
    await handle.close();
  }
}

/** The settings of the configuration file `file`, parsed as JSON and checked. */
export async function settingsFromFile(file: string): Promise<SettingsLayer> {
  const read = await readConfig(file);
  if ("problem" in read) return { values: {}, problems: [{ source: file, message: read.problem }] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(read.text);
  } catch {
    return { values: {}, problems: [{ source: file, message: "The file is not valid JSON." }] };
  }
  return settingsFromObject(parsed, file);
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
