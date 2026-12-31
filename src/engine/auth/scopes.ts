// What a token may allow (docs/reference/tokens.md#scopes). A static token's entry and an issuer's
// map grant scopes, each by its own name or several by the name of a set; the server checks only
// scopes. The names of both are public interface, and so is what a set holds: one that grew with a
// release would give callers rights their operator never entered.

/**
 * Every scope a token can grant. `render` allows rendering and validating, with the jobs and the
 * MCP tools; the `reports:` ones are for the reports people upload.
 */
const SCOPES = [
  "render",
  "reports:create",
  "reports:change",
  "reports:delete",
  "reports:manage",
] as const;

export type Scope = (typeof SCOPES)[number];

/** The sets: `user` for who prints and keeps reports, `manager` for who looks after everybody's. */
export const SCOPE_SETS = {
  user: ["render", "reports:create", "reports:change", "reports:delete"],
  manager: ["render", "reports:create", "reports:change", "reports:delete", "reports:manage"],
} as const satisfies Record<string, readonly Scope[]>;

/** What a token's entry or an issuer's map grants: a scope or a set. */
export type Grant = Scope | keyof typeof SCOPE_SETS;

/** Every name an entry may grant. */
export const GRANTS: readonly Grant[] = [
  ...SCOPES,
  ...(Object.keys(SCOPE_SETS) as (keyof typeof SCOPE_SETS)[]),
];

/** Whether `value` is the name of a scope or a set. */
export const isGrant = (value: unknown): value is Grant =>
  (GRANTS as readonly unknown[]).includes(value);

const isSet = (grant: Grant): grant is keyof typeof SCOPE_SETS => Object.hasOwn(SCOPE_SETS, grant);

/** The scopes `grants` give together. */
export const scopesOf = (grants: readonly Grant[]): Set<Scope> =>
  new Set(
    grants.flatMap((grant): readonly Scope[] => (isSet(grant) ? SCOPE_SETS[grant] : [grant])),
  );
