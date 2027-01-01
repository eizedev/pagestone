// Writes the tables of the operator's settings into docs/reference/configuration.md, each
// between its marker comment and the end marker, from SETTINGS (src/engine/settings/settings.ts):
// one table for each group of STARTS, in its order. The prose around them is written by hand. test/server/settings-docs.test.ts fails until the committed tables are what this writes:
// run `npm run settings` after a change to the settings.
import { readFileSync, writeFileSync } from "node:fs";
import { ceilingOf } from "../src/engine/settings/schema.ts";
import { UNBOUNDED } from "../src/engine/settings/define.ts";
import { SETTINGS, type IntegerSetting, type Setting } from "../src/engine/settings/settings.ts";

export const PAGE = new URL("../docs/reference/configuration.md", import.meta.url);

/** The comment before each written table, by the group of its settings. */
export const STARTS = {
  limits: "<!-- The table below is written by npm run settings. Do not edit it by hand. -->",
  server:
    "<!-- The server's table below is written by npm run settings. Do not edit it by hand. -->",
  jobs: "<!-- The jobs' table below is written by npm run settings. Do not edit it by hand. -->",
  log: "<!-- The log's table below is written by npm run settings. Do not edit it by hand. -->",
  docs: "<!-- The docs' table below is written by npm run settings. Do not edit it by hand. -->",
  webhooks:
    "<!-- The webhooks' table below is written by npm run settings. Do not edit it by hand. -->",
  render:
    "<!-- The render's table below is written by npm run settings. Do not edit it by hand. -->",
  browser:
    "<!-- The print browser's table below is written by npm run settings. Do not edit it by hand. -->",
  branding:
    "<!-- The branding's table below is written by npm run settings. Do not edit it by hand. -->",
  locale:
    "<!-- The locale's table below is written by npm run settings. Do not edit it by hand. -->",
  design:
    "<!-- The design's table below is written by npm run settings. Do not edit it by hand. -->",
  fonts: "<!-- The fonts' table below is written by npm run settings. Do not edit it by hand. -->",
  templates:
    "<!-- The templates' table below is written by npm run settings. Do not edit it by hand. -->",
  reports:
    "<!-- The reports' table below is written by npm run settings. Do not edit it by hand. -->",
  folders:
    "<!-- The folders' table below is written by npm run settings. Do not edit it by hand. -->",
  storage:
    "<!-- The storage table below is written by npm run settings. Do not edit it by hand. -->",
} as const;
export const END = "<!-- End of the written table. -->";

const MIB = 1024 * 1024;

/** A number as the docs write it, with the unit its key names in words. */
function amount(key: string, value: number): string {
  // a port is a name more than an amount: 8080, not 8,080
  if (key.startsWith("server.")) return String(value);
  const plain = value.toLocaleString("en-US");
  if (/bytes$/i.test(key) && value >= MIB && value % MIB === 0) {
    return `${plain} (${String(value / MIB)} MiB)`;
  }
  if (key.endsWith("Ms") && value >= 1000 && value % 1000 === 0) {
    return `${plain} (${String(value / 1000)} s)`;
  }
  return plain;
}

/** What a whole-number setting allows, as the table states it. */
const range = ({ key, min, max }: IntegerSetting) =>
  max === UNBOUNDED ? `${String(min)} or more` : `${String(min)} to ${amount(key, max)}`;

/** A setting's default as the table writes it. */
function shownDefault(setting: Setting): string {
  if (setting.kind === "integer") return amount(setting.key, setting.default);
  if (setting.kind === "folder") return setting.unset;
  if (setting.kind === "names") return "none";
  if (setting.kind === "url") return "the Host a request names";
  if (setting.kind === "line")
    return setting.default === null ? setting.unset : `\`${setting.default}\``;
  return `\`${String(setting.default)}\``;
}

/** What a setting allows, as the table states it. */
function allowed(setting: Setting): string {
  switch (setting.kind) {
    case "integer":
      return range(setting);
    case "boolean":
      return "`true` or `false`";
    case "host":
      return "an IP address or a host name";
    case "choice":
      return setting.values.map((value) => `\`${value}\``).join(", ");
    case "folder":
      return "the path of a folder";
    case "names":
      return setting.of === "path"
        ? "paths, in a variable separated as in `PATH`"
        : "host names, in a variable separated by commas";
    case "url":
      return "an `http:` or `https:` address without a query";
    case "line":
      return setting.off ? `${setting.allowed}; \`none\` for none` : setting.allowed;
    case "tokens":
      // the tokens have no table: their page describes the list
      return "a list of tokens";
    case "issuers":
      return "a list of issuers";
  }
}

/** The table of the settings of `group`: one row per setting, in the order of SETTINGS. */
export function settingsTable(group: keyof typeof STARTS): string {
  const settings = SETTINGS.filter((setting) => setting.key.startsWith(`${group}.`));
  // a group with a measured ceiling says what is known of each of its numbers' ceilings
  const ceilings = settings.some((setting) => setting.kind === "integer" && setting.measured);
  const cells = (setting: Setting) => [
    `\`${setting.key}\``,
    `\`${setting.variable ?? "none"}\``,
    shownDefault(setting),
    allowed(setting),
    ...(ceilings ? [setting.kind === "integer" ? ceilingOf(setting) : "no ceiling"] : []),
    `[why](../${setting.docs})`,
  ];
  const head = ["Key", "Environment variable", "Default", "Allowed"];
  const columns = ceilings ? [...head, "Why the ceiling", "Reason"] : [...head, "Reason"];
  return [columns, columns.map(() => "---"), ...settings.map(cells)]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");
}

/** The page with each table between its markers written again. */
export function pageWith(page: string): string {
  let written = page;
  for (const [group, start] of Object.entries(STARTS) as [keyof typeof STARTS, string][]) {
    const from = written.indexOf(start);
    const end = written.indexOf(END, from);
    if (from === -1 || end === -1)
      throw new Error(`the page has no markers for the ${group} table`);
    written = `${written.slice(0, from + start.length)}\n\n${settingsTable(group)}\n\n${written.slice(end)}`;
  }
  return written;
}

if (import.meta.main) {
  writeFileSync(PAGE, pageWith(readFileSync(PAGE, "utf8")));
}
