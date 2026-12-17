// The rules for the tokens the templates read, which a JSON Schema cannot check: a page with no
// room inside its margins, a negative font size, a page width that is not a length (#27). A
// request's design replaces the default tokens one by one, so a rule reads each token as it
// prints: the request's where it has one, the default's otherwise.
import type { TokenIssue } from "./check.ts";
import type { ResolvedToken } from "./dtcg.ts";
import { tokens as defaults } from "./generated/default.ts";
import { DIMENSION_UNITS, points, type DimensionUnit, type DimensionValue } from "./values.ts";

/** What the templates read a group of tokens as, and the least each may be. */
interface Role {
  group: readonly string[];
  type: "dimension" | "number";
  /** above zero, or zero and above */
  least: "positive" | "zero";
}

const ROLES: readonly Role[] = [
  { group: ["page", "width"], type: "dimension", least: "positive" },
  { group: ["page", "height"], type: "dimension", least: "positive" },
  { group: ["page", "margin"], type: "dimension", least: "zero" },
  { group: ["font", "size"], type: "dimension", least: "positive" },
  { group: ["font", "line-height"], type: "number", least: "positive" },
  { group: ["space"], type: "dimension", least: "zero" },
  { group: ["border"], type: "dimension", least: "zero" },
];

/** The two margins across each side of the page: together they must leave room on it. */
const SIDES = [
  { side: "page.width", margins: ["page.margin.inside", "page.margin.outside"] },
  { side: "page.height", margins: ["page.margin.top", "page.margin.bottom"] },
] as const;

const within = (path: readonly string[], group: readonly string[]) =>
  group.every((name, i) => path[i] === name);

/** The problem of a token with a role: another type, or a value below the least of its role. */
function roleIssue({ path, type, value }: ResolvedToken, role: Role): TokenIssue | undefined {
  if (type !== role.type) {
    const message = `The templates read this token as a ${role.type}`;
    return { path, code: "typeMismatch", message, hint: `Give it the $type ${role.type}.` };
  }
  const amount = type === "dimension" ? points(value as DimensionValue) : (value as number);
  if (role.least === "positive" && amount <= 0) {
    const message = "The templates need this token above zero";
    return { path, code: "tokenRange", message, hint: "Give it a value above zero." };
  }
  if (role.least === "zero" && amount < 0) {
    const message = "The templates need this token at zero or above";
    return { path, code: "tokenRange", message, hint: "Give it a value of zero or more." };
  }
  return undefined;
}

/** Far less than any printer resolves, far more than the rounding of a conversion. */
const ROUNDING = 0.001;

const LENGTH = new RegExp(`^(-?\\d+(?:\\.\\d+)?)(${DIMENSION_UNITS.join("|")})$`);

/** A length of the default design, from the CSS text the generator wrote for it. */
function defaultLength(name: string): number {
  let node: unknown = defaults;
  for (const key of name.split(".")) node = (node as Record<string, unknown>)[key];
  const match = typeof node === "string" ? LENGTH.exec(node) : null;
  if (match === null) throw new Error(`The default design has no length ${name}`);
  return points({ value: Number(match[1]), unit: match[2] as DimensionUnit });
}

/**
 * Whether the margins across each side leave room on the page, read as they print. `lengths` holds
 * the design's own lengths that passed; a side with one of `failed` waits for its fix.
 */
function sideIssues(
  lengths: ReadonlyMap<string, number>,
  failed: ReadonlySet<string>,
): TokenIssue[] {
  const issues: TokenIssue[] = [];
  for (const { side, margins } of SIDES) {
    const names = [side, ...margins];
    const own = names.find((name) => lengths.has(name));
    if (own === undefined || names.some((name) => failed.has(name))) continue;
    const [page = 0, first = 0, second = 0] = names.map(
      (name) => lengths.get(name) ?? defaultLength(name),
    );
    // a thousandth of a point absorbs the rounding of a unit's conversion: 110 mm and 100 mm fill 210 mm
    if (first + second < page - ROUNDING) continue;
    issues.push({
      path: own.split("."),
      code: "pageMargins",
      message: `${margins[0]} and ${margins[1]} leave no room within ${side}`,
      hint: `Make ${side} larger or the margins smaller.`,
    });
  }
  return issues;
}

/** Every problem of the tokens the templates read, among tokens whose values fit their types. */
export function roleIssues(tokens: readonly ResolvedToken[]): TokenIssue[] {
  const issues: TokenIssue[] = [];
  // the lengths a side of the page is made of, when the design has them and they passed
  const lengths = new Map<string, number>();
  const failed = new Set<string>();
  for (const token of tokens) {
    const role = ROLES.find(({ group }) => within(token.path, group));
    if (role === undefined) continue;
    const name = token.path.join(".");
    const issue = roleIssue(token, role);
    if (issue === undefined) {
      if (role.type === "dimension") lengths.set(name, points(token.value as DimensionValue));
    } else {
      issues.push(issue);
      failed.add(name);
    }
  }
  return [...issues, ...sideIssues(lengths, failed)];
}
