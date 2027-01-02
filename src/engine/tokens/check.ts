// The checks of a design from outside that a JSON Schema cannot make: the type a token gets from
// its group or its alias target, aliases that point nowhere or in a circle, two names that become
// one CSS property, also with a token of the default design, a token where the default design has
// a group or inside one of its tokens, the number of tokens, and the rules for the tokens the
// templates read (rules.ts). They run after the token schema passed, so every value already has
// one of the shapes of values.ts.
import type { HintReader } from "../settings/raise.ts";
import { cssName } from "./css.ts";
import type { TokenGroup } from "./dtcg.ts";
import { defaultNodeAt, defaultPathOf } from "./defaults.ts";
import { resolveEach, resolveTokens, TokenProblem, type ResolvedToken } from "./dtcg.ts";
import { printedTokens } from "./layers.ts";
import { roleIssues } from "./rules.ts";
import { FONT_WEIGHT, valueFits } from "./values.ts";

/** A problem of one token, at its path in the tree. */
export interface TokenIssue {
  path: readonly string[];
  code: string;
  message: string;
  hint: string;
}

const HINTS: Record<TokenProblem["code"], string> = {
  aliasMissing: "Point the alias at a token that exists, such as {color.accent}.",
  aliasCycle: "Give one token of the cycle a value of its own.",
  typeMissing: "Give the token a $type, or give its group one.",
  typeMismatch: "Give the token a value of its type, or change its $type.",
};

/** The cssNameClash of a token whose CSS property another token has, in the design or by default. */
function nameClash(
  path: readonly string[],
  names: ReadonlyMap<string, string>,
): TokenIssue | undefined {
  const name = cssName(path);
  const other = names.get(name);
  if (other !== undefined) {
    const message = `This token and ${other} both become the CSS property ${name}`;
    return { path, code: "cssNameClash", message, hint: "Rename one of them." };
  }
  const fixed = defaultPathOf(name);
  if (fixed === undefined || fixed === path.join(".")) return undefined;
  const message = `This token becomes the CSS property ${name}, which the default design's ${fixed} already has`;
  const hint = `Write it as ${fixed} to change that token, or rename it.`;
  return { path, code: "cssNameClash", message, hint };
}

/**
 * The tokenPath issue of a token that the default design cannot take at its path: where it has a
 * group, such as `border.width`, or inside one of its tokens, such as `color.accent.hover`. The
 * stylesheet would take such a token under a property no template reads, and the charts, which
 * read the design by path, could not lay it over the default design.
 */
function pathOverlap(path: readonly string[]): TokenIssue | undefined {
  const at = defaultNodeAt(path);
  const dotted = path.join(".");
  if (at !== undefined && "group" in at) {
    const message = `The default design's ${dotted} is a group of tokens, not a token`;
    const hint = `Write it as one of its tokens, such as ${dotted}.${at.group[0] ?? ""}.`;
    return { path, code: "tokenPath", message, hint };
  }
  for (let end = path.length - 1; end > 0; end--) {
    const above = defaultNodeAt(path.slice(0, end));
    if (above === undefined || !("token" in above)) continue;
    const token = path.slice(0, end).join(".");
    const message = `The default design's ${token} is a token, so it holds no tokens`;
    return {
      path,
      code: "tokenPath",
      message,
      hint: `Give it a name of its own, such as brand.${path.at(-1) ?? ""}.`,
    };
  }
  return undefined;
}

/** How many tokens the tree holds, counted until `most` is passed. */
function countTokens(group: Record<string, unknown>, most: number): number {
  let count = 0;
  for (const [name, node] of Object.entries(group)) {
    if (name.startsWith("$") || typeof node !== "object" || node === null) continue;
    count += "$value" in node ? 1 : countTokens(node as Record<string, unknown>, most - count);
    if (count > most) break;
  }
  return count;
}

function problems(
  tree: TokenGroup,
  below: TokenGroup | undefined,
  reader: HintReader,
): TokenIssue[] {
  const issues: TokenIssue[] = [];
  const reported = new Set<TokenProblem>();
  const names = new Map<string, string>();
  const fitting: ResolvedToken[] = [];
  for (const entry of resolveEach(tree)) {
    if (entry instanceof TokenProblem) {
      // a token that aliases a broken one shares its problem; it is reported where it is
      if (!reported.has(entry)) {
        const { path, code } = entry;
        const message = reader === "operator" ? entry.message : entry.withheld;
        issues.push({ path, code, message, hint: HINTS[code] });
      }
      reported.add(entry);
      continue;
    }
    const { path, type, value } = entry;
    const outOfRange =
      type === "fontWeight" &&
      typeof value === "number" &&
      (value < FONT_WEIGHT.minimum || value > FONT_WEIGHT.maximum);
    const fits = valueFits(type, value) && !outOfRange;
    // an alias to a token that does not fit shares its value: the error is reported at the target
    if (fits) fitting.push(entry);
    else if (entry.aliasOf === undefined) {
      const message = outOfRange
        ? `The value is out of range for a ${type}, the type the token has from its group`
        : `The value is not a ${type}, the type the token has from its group`;
      issues.push({ path, code: "typeMismatch", message, hint: HINTS.typeMismatch });
    }
    const clash = nameClash(path, names) ?? pathOverlap(path);
    if (clash !== undefined) issues.push(clash);
    names.set(cssName(path), path.join("."));
  }
  const printed = printedTokens(below === undefined ? [] : resolveTokens(below), fitting);
  return [...issues, ...roleIssues(printed)];
}

/**
 * Every problem of a design token tree that passed the token schema. `below` is the design under it,
 * checked before, which prints where the tree has no token. For a caller, no message holds a value.
 */
export function checkTokens(
  tree: TokenGroup,
  most: number,
  below?: TokenGroup,
  reader: HintReader = "operator",
): TokenIssue[] {
  if (countTokens(tree, most) > most) {
    const message = `The design holds more than ${String(most)} tokens`;
    return [{ path: [], code: "maxTokens", message, hint: `Use at most ${String(most)} tokens.` }];
  }
  return problems(tree, below, reader);
}
