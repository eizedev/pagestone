// Every block type of the report schema: the content blocks (content.ts) and the blocks that lay
// out a page, which stand only in a section.
import { columns } from "./columns.ts";
import { CONTENT_RULES, rule, type ContentRules, type Rule } from "./content.ts";
import { cover, pagebreak } from "./page.ts";

/**
 * The rules of every block type: the first content blocks, the layout blocks, then the content
 * blocks that came later. A new block type goes at the end: an error's `schemaPath` names a rule
 * by its place, so reordering the rules changes the paths callers see. The docs list the blocks by
 * what they do instead.
 */
export const BLOCK_RULES: BlockRules = [
  CONTENT_RULES[0],
  CONTENT_RULES[1],
  CONTENT_RULES[2],
  CONTENT_RULES[3],
  CONTENT_RULES[4],
  CONTENT_RULES[5],
  CONTENT_RULES[6],
  CONTENT_RULES[7],
  CONTENT_RULES[8],
  CONTENT_RULES[9],
  rule(columns),
  rule(pagebreak),
  rule(cover),
  CONTENT_RULES[10],
  CONTENT_RULES[11],
];

/**
 * The content rules one by one, with the layout rules where they came. Not a spread of
 * ContentRules: TypeScript flattens a spread tuple into a type without a name, and the package's
 * type declarations would spell out every block's schema again where the report names the rules.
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
  ContentRules[10],
  ContentRules[11],
];

/** The `type` of every block. */
export const BLOCK_TYPES = BLOCK_RULES.map((rule) => rule.then.properties.type.const);
