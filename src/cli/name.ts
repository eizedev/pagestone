// The name the command line calls itself in its help and messages, and the command a hint tells
// the reader to type. An operator can set another name (decision 0002); the command stays
// `pagestone`. The name never comes from argv[1]: a shell alias, a wrapper script and the npm shim
// on Windows give the real script's path there.
import { BRANDING_LIMITS, CLI_NAME_VARIABLE, COMMAND, UNPRINTABLE } from "../engine/index.ts";

export { COMMAND } from "../engine/index.ts";

/**
 * The display name: `PAGESTONE_CLI_NAME` without its control characters and cut to the length
 * of a branding name, else the setting `branding.name` where it gives a name of its own
 * (`brandingName`, checked with the settings), else `pagestone`. The variable of the command line
 * wins over the name of every interface, so an operator can give the command line a name of its
 * own.
 */
export function displayName(env: NodeJS.ProcessEnv, brandingName?: string): string {
  const given = (env[CLI_NAME_VARIABLE] ?? "").replace(UNPRINTABLE, "").trim();
  const name = Array.from(given).slice(0, BRANDING_LIMITS.name).join("").trim();
  return name === "" ? (brandingName ?? COMMAND) : name;
}

/** A word every shell takes as it is, and one a Windows shell does: there, a backslash is no escape. */
const PLAIN = { posix: /^[\w./:-]+$/, windows: /^[\w./:\\~-]+$/ };

/**
 * `text` as one word of a command to type, quoted when it holds more than plain characters, so that a
 * shell runs nothing that stands in it. On Windows, cmd knows only double quotes, in which PowerShell
 * replaces a $ and a backtick and ends the text at a curly quote. So text with one of them is
 * undefined: no one form is right in both shells.
 */
export function shellWord(
  text: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  if (platform !== "win32") {
    return PLAIN.posix.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
  }
  if (PLAIN.windows.test(text)) return text;
  return /[$`\u2018-\u201e]/.test(text) ? undefined : `"${text}"`;
}

/** A command to type next: as one where a shell takes its folder safely, and always as a line to read. */
export interface NextCommand {
  readonly command?: string;
  readonly line: string;
}

/** The command `before` with the folder `text` after it. */
export function nextCommand(
  before: string,
  text: string,
  platform: NodeJS.Platform = process.platform,
): NextCommand {
  const word = shellWord(text, platform);
  if (word === undefined) {
    return { line: `  ${before}, followed by this folder in the quotes of your shell: ${text}` };
  }
  const command = `${before} ${word}`;
  return { command, line: `  ${command}` };
}
