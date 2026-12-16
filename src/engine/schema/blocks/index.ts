// Every block type of the report schema, picked by its `type`: one rule per block type. A block
// whose `type` names a rule is checked against that rule's schema, and only against it. A choice
// (oneOf) would check every block against every schema, and the failures of a broken report would
// grow with the number of block types.
import { heading } from "./heading.ts";
import { image, svg } from "./image.ts";
import { kpi } from "./kpi.ts";
import { pivot } from "./pivot.ts";
import { table } from "./table.ts";
import { textBlock } from "./text.ts";

interface Typed {
  readonly properties: { readonly type: { readonly const: string } };
}

/** The rule of one block type: its schema, for a block of its `type`. */
interface Rule<S extends Typed> {
  // without `required`, a block with no type would match every rule
  readonly if: {
    readonly required: readonly ["type"];
    readonly properties: { readonly type: { readonly const: S["properties"]["type"]["const"] } };
  };
  readonly then: S;
}

function rule<const S extends Typed>(schema: S): Rule<S> {
  return {
    if: { required: ["type"], properties: { type: { const: schema.properties.type.const } } },
    then: schema,
  };
}

/**
 * The rules, in the order the docs list the blocks. A new block type goes at the end: an error's
 * `schemaPath` names a rule by its place, so reordering the rules changes the paths callers see.
 * The type names each schema instead of spelling it out, so the package's type declarations hold
 * each block's schema once.
 */
export const BLOCK_RULES: BlockRules = [
  rule(heading),
  rule(textBlock),
  rule(kpi),
  rule(table),
  rule(pivot),
  rule(image),
  rule(svg),
];

export type BlockRules = readonly [
  Rule<typeof heading>,
  Rule<typeof textBlock>,
  Rule<typeof kpi>,
  Rule<typeof table>,
  Rule<typeof pivot>,
  Rule<typeof image>,
  Rule<typeof svg>,
];

/** The `type` of every block. */
export const BLOCK_TYPES = BLOCK_RULES.map((rule) => rule.then.properties.type.const);
