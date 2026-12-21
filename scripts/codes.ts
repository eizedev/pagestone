// Writes the catalogue of codes (src/engine/codes/) into docs/reference/problems.md, between its
// marker comment and the end marker: one section for each area, a table row for each code with
// its anchor, its exit code and its HTTP status. The prose above the marker is written by hand.
// test/engine/codes.test.ts fails until the committed page is what this writes: run
// `npm run codes` after a change to a code.
import { readFileSync, writeFileSync } from "node:fs";
import { CODE_AREAS, CODES, type CodeArea, type CodeEntry } from "../src/engine/codes/index.ts";

export const PAGE = new URL("../docs/reference/problems.md", import.meta.url);
export const START =
  "<!-- The codes below are written by npm run codes. Do not edit them by hand. -->";
export const END = "<!-- End of the written codes. -->";

/** A link from the reference page to `see`, a page relative to docs/. */
function link(see: string): string {
  const [page = "", anchor] = see.split("#");
  // the page lies in reference/: its neighbours by their names, the others from the docs root
  const target =
    page === "reference/problems.md"
      ? ""
      : page.startsWith("reference/")
        ? page.slice("reference/".length)
        : `../${page}`;
  return `[more](${target}${anchor === undefined ? "" : `#${anchor}`})`;
}

/** A number of the table, or a dash where a code has none. */
const shown = (value: number | undefined) => (value === undefined ? "-" : String(value));

/** `text` with the names of settings in backticks, which a hint on a terminal leaves out. */
const withKeys = (text: string) =>
  text.replace(/(?<![\w`.])(?:limits|jobs|render|browser)\.[A-Za-z.]*[A-Za-z]/g, "`$&`");

/** The table row of one code. */
function row(code: string, entry: CodeEntry): string {
  const action = withKeys(entry.action);
  const what = entry.see === undefined ? action : `${action} ${link(entry.see)}`;
  const { level, exit, status, meaning } = entry;
  return `| <span id="${code}"></span>\`${code}\` | ${level} | ${shown(exit)} | ${shown(status)} | ${meaning} | ${what} |`;
}

/** The sections of every area, in the order of CODE_AREAS. */
export function codesText(): string {
  const entries = Object.entries(CODES);
  return (Object.entries(CODE_AREAS) as [CodeArea, string][])
    .map(([area, heading]) =>
      [
        `## ${heading}`,
        "",
        "| Code | Level | Exit | Status | What happened | What to do |",
        "| --- | --- | --- | --- | --- | --- |",
        ...entries
          .filter(([, entry]) => entry.area === area)
          .map(([code, entry]) => row(code, entry)),
      ].join("\n"),
    )
    .join("\n\n");
}

/** The page with the codes between its markers written again. */
export function pageWith(page: string): string {
  const from = page.indexOf(START);
  const end = page.indexOf(END, from);
  if (from === -1 || end === -1) throw new Error("the page has no markers for the codes");
  return `${page.slice(0, from + START.length)}\n\n${codesText()}\n\n${page.slice(end)}`;
}

if (import.meta.main) {
  writeFileSync(PAGE, pageWith(readFileSync(PAGE, "utf8")));
}
