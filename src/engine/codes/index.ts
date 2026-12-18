// Every code Pagestone answers with, errors and warnings together, each once with its level, its
// meaning and what to do (entry.ts). Codes are public interface: a new code is a minor change, a
// renamed or removed one a breaking change (docs/versioning.md). The reference page is written from
// here (scripts/codes.ts), and every problem and warning links its entry. The problems of the engine, the server and the command line type their `code` as Code,
// so the type check fails for a code without an entry.
import { docsLink, type Branding } from "../branding.ts";
import { BLOCK_CODES } from "./blocks.ts";
import type { CodeEntry } from "./entry.ts";
import { CLI_CODES, SERVER_CODES } from "./interfaces.ts";
import { PRINTING_CODES, TEMPLATE_CODES } from "./printing.ts";
import { DATA_CODES, REQUEST_CODES, WARNING_CODES } from "./request.ts";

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
