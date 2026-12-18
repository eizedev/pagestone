// The content blocks of the report schema, picked by their `type`: one rule per block type. A
// block whose `type` names a rule is checked against that rule's schema, and only against it. A
// choice (oneOf) would check every block against every schema, and the failures of a broken report
// would grow with the number of block types. Content blocks stand in a section or in a column of a
// columns block; the layout blocks, which stand only in a section, are in index.ts.
import { address } from "./address.ts";
import { chart } from "./chart.ts";
import { diagram } from "./diagram.ts";
import { heading } from "./heading.ts";
import { image, svg } from "./image.ts";
import { keyvalue } from "./keyvalue.ts";
import { kpi } from "./kpi.ts";
import { lineitems } from "./lineitems.ts";
import { pivot } from "./pivot.ts";
import { table } from "./table.ts";
import { textBlock } from "./text.ts";

interface Typed {
  readonly properties: { readonly type: { readonly const: string } };
}

/** The rule of one block type: its schema, for a block of its `type`. */
export interface Rule<S extends Typed> {
  // without `required`, a block with no type would match every rule
  readonly if: {
    readonly required: readonly ["type"];
    readonly properties: { readonly type: { readonly const: S["properties"]["type"]["const"] } };
  };
  readonly then: S;
}

export function rule<const S extends Typed>(schema: S): Rule<S> {
  return {
    if: { required: ["type"], properties: { type: { const: schema.properties.type.const } } },
    then: schema,
  };
}

/**
 * The rules of the content blocks, in the order they came. A new content block goes at the end,
 * here and in the report's rules (index.ts): an error's `schemaPath` names a rule by its place, so
 * reordering the rules changes the paths callers see. The type names each schema instead of
 * spelling it out, so the package's type declarations hold each block's schema once.
 */
export const CONTENT_RULES: ContentRules = [
  rule(heading),
  rule(textBlock),
  rule(kpi),
  rule(table),
  rule(pivot),
  rule(image),
  rule(svg),
  rule(address),
  rule(keyvalue),
  rule(lineitems),
  rule(diagram),
  rule(chart),
];

export type ContentRules = readonly [
  Rule<typeof heading>,
  Rule<typeof textBlock>,
  Rule<typeof kpi>,
  Rule<typeof table>,
  Rule<typeof pivot>,
  Rule<typeof image>,
  Rule<typeof svg>,
  Rule<typeof address>,
  Rule<typeof keyvalue>,
  Rule<typeof lineitems>,
  Rule<typeof diagram>,
  Rule<typeof chart>,
];

/** The `type` of every content block. */
export const CONTENT_TYPES = CONTENT_RULES.map((rule) => rule.then.properties.type.const);

/** The schema of a block: one of `T`, checked against the rule of its type among `R`. */
export interface BlockItem<T extends string, R> {
  readonly type: "object";
  readonly description: string;
  readonly properties: {
    readonly type: { readonly description: string; readonly enum: readonly T[] };
  };
  readonly required: readonly ["type"];
  readonly allOf: R;
}

/**
 * A block of one of `types`, checked against the rule of its type among `rules`. Its type names
 * the rules instead of spelling them out, so the package's type declarations hold them once.
 */
export function blockItem<const T extends string, R>(
  types: readonly T[],
  rules: R,
): BlockItem<T, R> {
  return {
    type: "object",
    description: `A block. Its \`type\` is one of ${types.join(", ")}.`,
    properties: {
      type: { description: `The kind of block: one of ${types.join(", ")}.`, enum: types },
    },
    required: ["type"],
    allOf: rules,
  };
}
