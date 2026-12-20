// The checks of a design from outside that a JSON Schema cannot make: the type a token gets from
// its group or its alias target, aliases that point nowhere or in a circle, two names that become
// one CSS property, also with a token of the default design, the number of tokens, and the rules
// for the tokens the templates read (rules.ts). They run after the token schema passed, so every value already has one of the shapes
// of values.ts.
import { cssName } from "./css.ts";
import type { TokenGroup } from "./dtcg.ts";
import { tokens as defaults } from "./generated/default.ts";
import { resolveEach, TokenProblem, type ResolvedToken } from "./dtcg.ts";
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

/** The path of each token of a tree of CSS text, such as the generated default design. */
function leafPaths(group: object, above: readonly string[] = []): string[][] {
  return Object.entries(group).flatMap(([name, node]: [string, unknown]) =>
    typeof node === "object" && node !== null
      ? leafPaths(node, [...above, name])
      : [[...above, name]],
  );
}

/**
 * The default design's token of each CSS property. A design's token takes the place of the
 * default's at the same path; at another path with the same CSS property, such as
 * `font.line.height.body` beside `font.line-height.body`, it would replace it without a word.
 */
const DEFAULT_NAMES: ReadonlyMap<string, string> = new Map(
  leafPaths(defaults).map((path) => [cssName(path), path.join(".")]),
);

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
  const fixed = DEFAULT_NAMES.get(name);
  if (fixed === undefined || fixed === path.join(".")) return undefined;
  const message = `This token becomes the CSS property ${name} of the default design's ${fixed}, and would take its place`;
  const hint = `Write it as ${fixed} to change that token, or rename it.`;
  return { path, code: "cssNameClash", message, hint };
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

function problems(tree: TokenGroup): TokenIssue[] {
  const issues: TokenIssue[] = [];
  const reported = new Set<TokenProblem>();
  const names = new Map<string, string>();
  const fitting: ResolvedToken[] = [];
  for (const entry of resolveEach(tree)) {
    if (entry instanceof TokenProblem) {
      // a token that aliases a broken one shares its problem; it is reported where it is
      if (!reported.has(entry)) {
        const { path, code, message } = entry;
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
    const clash = nameClash(path, names);
    if (clash !== undefined) issues.push(clash);
    names.set(cssName(path), path.join("."));
  }
  return [...issues, ...roleIssues(fitting)];
}

/** Every problem of a design token tree that passed the token schema. */
export function checkTokens(tree: TokenGroup, most: number): TokenIssue[] {
  if (countTokens(tree, most) > most) {
    const message = `The design holds more than ${String(most)} tokens`;
    return [{ path: [], code: "maxTokens", message, hint: `Use at most ${String(most)} tokens.` }];
  }
  return problems(tree);
}
