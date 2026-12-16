// Every block type of the report schema: the content blocks (content.ts), then the blocks that
// lay out a page, which stand only in a section.
import { columns } from "./columns.ts";
import { CONTENT_RULES, rule, type ContentRules, type Rule } from "./content.ts";
import { cover, pagebreak } from "./page.ts";

/**
 * The rules of every block type, in the order the docs list the blocks. A new block type goes at
 * the end: an error's `schemaPath` names a rule by its place, so reordering the rules changes the
 * paths callers see.
 */
export const BLOCK_RULES: BlockRules = [
  ...CONTENT_RULES,
  rule(columns),
  rule(pagebreak),
  rule(cover),
];

/**
 * The content rules one by one, then the layout rules. Not a spread of ContentRules: TypeScript
 * flattens a spread tuple into a type without a name, and the package's type declarations would
 * spell out every block's schema again where the report names the rules. BLOCK_RULES checks that
 * the content rules come first, in their order.
 */
export type BlockRules = readonly [
  ContentRules[0],
  ContentRules[1],
  ContentRules[2],
  ContentRules[3],
  ContentRules[4],
  ContentRules[5],
  ContentRules[6],
  ContentRules[7],
  ContentRules[8],
  ContentRules[9],
  Rule<typeof columns>,
  Rule<typeof pagebreak>,
  Rule<typeof cover>,
];

/** The `type` of every block. */
export const BLOCK_TYPES = BLOCK_RULES.map((rule) => rule.then.properties.type.const);
