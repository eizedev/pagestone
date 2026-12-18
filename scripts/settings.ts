// Writes the table of the server's settings into docs/reference/configuration.md, between
// two marker comments, from SETTINGS (src/engine/settings/settings.ts). The prose around it is written by
// hand. test/server/settings-docs.test.ts fails until the committed table is what this writes:
// run `npm run settings` after a change to the settings.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SETTINGS, UNBOUNDED, type Setting } from "../src/engine/settings/settings.ts";

export const PAGE = new URL("../docs/reference/configuration.md", import.meta.url);

/** The comments around the written table. */
export const START =
  "<!-- The table below is written by npm run settings. Do not edit it by hand. -->";
export const END = "<!-- End of the written table. -->";

const MIB = 1024 * 1024;

/** The issue that measures the ceilings not measured yet, by its number. */
const CEILINGS_ISSUE = 237;

/** A number as the docs write it, with the unit its key names in words. */
function amount(key: string, value: number): string {
  const plain = value.toLocaleString("en-US");
  if (key.endsWith("Bytes") && value >= MIB && value % MIB === 0) {
    return `${plain} (${String(value / MIB)} MiB)`;
  }
  if (key.endsWith("Ms") && value >= 1000 && value % 1000 === 0) {
    return `${plain} (${String(value / 1000)} s)`;
  }
  return plain;
}

/** What a setting allows, as the table states it. */
const allowed = ({ key, min, max }: Setting) =>
  max === UNBOUNDED ? `${String(min)} or more` : `${String(min)} to ${amount(key, max)}`;

/** Why the setting's ceiling is where it is, or that it is not measured yet and what bounds it. */
function ceiling({ maxReason, ceilingKnown }: Setting): string {
  if (ceilingKnown && maxReason !== null) return maxReason;
  const issue = String(CEILINGS_ISSUE);
  const open = `not measured yet ([#${issue}](https://github.com/eizedev/pagestone/issues/${issue}))`;
  return maxReason === null ? open : `${open}; the range stops at ${maxReason}`;
}

/** The table: one row per setting, in the order of SETTINGS. */
export function settingsTable(): string {
  const rows = SETTINGS.map(
    (setting) =>
      `| \`${setting.key}\` | \`${setting.variable}\` | ${amount(setting.key, setting.default)} | ${allowed(setting)} | ${ceiling(setting)} | [why](../${setting.docs}) |`,
  );
  return [
    "| Key | Environment variable | Default | Allowed | Ceiling | Reason |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

/** The page with the table between the markers written again. */
export function pageWith(page: string): string {
  const start = page.indexOf(START);
  const end = page.indexOf(END);
  if (start === -1 || end < start) throw new Error("the page has no markers for the table");
  return `${page.slice(0, start + START.length)}\n\n${settingsTable()}\n\n${page.slice(end)}`;
}

// run as a script (npm run settings), not when the test imports it
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(PAGE, pageWith(readFileSync(PAGE, "utf8")));
}
