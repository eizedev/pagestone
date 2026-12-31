// Every code Pagestone answers with, errors and warnings together, each once with its level, its
// meaning and what to do (entry.ts). Codes are public interface: a new code is a minor change, a
// renamed or removed one a breaking change (docs/versioning.md). The reference page is written from
// here (scripts/codes.ts), `pagestone explain` prints an entry, and every problem and warning links
// its entry. The problems of the engine, the server and the command line type their `code` as Code,
// so the type check fails for a code without an entry.
import { docsLink, type Branding } from "../branding.ts";
import { BLOCK_CODES } from "./blocks.ts";
import { DATA_CODES } from "./data.ts";
import type { CodeEntry } from "./entry.ts";
import { CLI_CODES, SERVER_CODES } from "./interfaces.ts";
import { PRINTING_CODES, TEMPLATE_CODES } from "./printing.ts";
import { REQUEST_CODES } from "./request.ts";
import { WARNING_CODES } from "./warnings.ts";

export { CODE_AREAS, type CodeArea, type CodeEntry, type CodeLevel } from "./entry.ts";

const ALL = {
  ...WARNING_CODES,
  ...REQUEST_CODES,
  ...DATA_CODES,
  ...BLOCK_CODES,
  ...TEMPLATE_CODES,
  ...PRINTING_CODES,
  ...SERVER_CODES,
  ...CLI_CODES,
};

export type Code = keyof typeof ALL;

/** Every code by its name, in the order of the reference page. */
export const CODES: Readonly<Record<Code, CodeEntry>> = Object.freeze(ALL);

/** The code of a warning. */
export type WarningCode = keyof typeof WARNING_CODES;

/** The entry of `code`, or undefined for a name that is no code; an own property only. */
export function codeEntry(code: string): CodeEntry | undefined {
  return Object.hasOwn(CODES, code) ? CODES[code as Code] : undefined;
}

/** The anchor of a code on the reference page, below the docs base. */
const codePage = (code: string) => `reference/problems/#${code}`;

/** The address of a docs page as the site publishes it: `concepts/printing/#the-sandbox`. */
export const sitePage = (see: string) => see.replace(/(?:\/index)?\.md(?=#|$)/, "/");

/** The link to the entry of `code` under `branding`'s docs base; none for no code or no docs. */
export const codeDocs = (branding: Branding, code: string): string | undefined =>
  codeEntry(code) === undefined ? undefined : docsLink(branding, codePage(code));

/** `problem` with the link to its code's entry, unless it links a page of its own already. */
export function withCodeDocs<T extends { readonly code: string; readonly docs?: string }>(
  problem: T,
  branding: Branding,
): T {
  if (problem.docs !== undefined) return problem;
  const docs = codeDocs(branding, problem.code);
  return docs === undefined ? problem : { ...problem, docs };
}

/** The edits that turn `a` into `b`: inserting, removing or changing one character. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const change = (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, change));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** The fewest characters of a name that count as the start of a code, so "c" lists no codes. */
const SHORTEST_PREFIX = 3;

/**
 * The codes nearest to `given`, at most `most`: first those that start with it, such as
 * `chart-labels-skipped` for `chart-labels`, then the rest by the edits from it, within a third of
 * its length.
 */
export function nearestCodes(given: string, most = 3): Code[] {
  const codes = Object.keys(CODES) as Code[];
  const starting =
    given.length < SHORTEST_PREFIX ? [] : codes.filter((code) => code.startsWith(given));
  const within = Math.max(2, Math.ceil(given.length / 3));
  const near = codes
    // a length that differs by more than `within` needs more edits: no distance to measure
    .filter((code) => Math.abs(code.length - given.length) <= within)
    .map((code) => ({ code, edits: distance(given, code) }))
    .filter(({ edits }) => edits <= within)
    .sort((a, b) => a.edits - b.edits || (a.code < b.code ? -1 : 1))
    .map(({ code }) => code);
  return [...new Set([...starting.sort(), ...near])].slice(0, most);
}
