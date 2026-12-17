// The rules for the tokens the templates read, which a JSON Schema cannot check: a page with no
// room inside its margins, a negative font size, a page width that is not a length (#27). A
// request's design replaces the default tokens one by one, so a rule reads each token as it
// prints: the request's where it has one, the default's otherwise.
import type { TokenIssue } from "./check.ts";
import type { ResolvedToken } from "./dtcg.ts";
import { tokens as defaults } from "./generated/default.ts";
import { DIMENSION_UNITS, points, type DimensionUnit, type DimensionValue } from "./values.ts";

/**
 * What the templates read the default design's tokens in a group as, and the least each may be. A
 * token the default design does not have, such as a design's own `border.color`, is free.
 */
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
  { group: ["logo"], type: "dimension", least: "positive" },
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
    const hint =
      role.type === "dimension"
        ? 'Give it the $type dimension and a length, such as { "value": 20, "unit": "mm" }.'
        : "Give it the $type number and a number as its value.";
    return { path, code: "typeMismatch", message, hint };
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

/** The CSS text the generator wrote for a token of the default design, if it has the token. */
function defaultText(path: readonly string[]): string | undefined {
  let node: unknown = defaults;
  for (const key of path) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, key)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === "string" ? node : undefined;
}

/** A length of the default design, in points. */
function defaultLength(name: string): number {
  const text = defaultText(name.split("."));
  const match = text === undefined ? null : LENGTH.exec(text);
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
    if (role === undefined || defaultText(token.path) === undefined) continue;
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
