// The TypeScript types of the documents the schemas describe, for the code that reads them after
// validation. The schemas are the one source: test/engine/schema-types.test.ts derives a type from
// each schema (json-schema-to-ts, which the package does not ship) and fails while these differ.
import type { TextBlock } from "../text/text-block.ts";
import type { TokenGroup } from "../tokens/dtcg.ts";

/** A heading block. */
interface HeadingBlock {
  type: "heading";
  text: string;
  level?: number;
}

export type Block = HeadingBlock | TextBlock;

export interface Section {
  title?: string;
  blocks: Block[];
}

/** A report: report-1.json. */
export interface Report {
  $schema?: string;
  schemaVersion: 1;
  title?: string;
  sections: Section[];
}

/** A design token document: tokens-1.json. */
export interface TokenDocument {
  $schema?: string;
  schemaVersion: 1;
  tokens: TokenGroup;
}

/** A render request: request-1.json. */
export interface RenderRequest {
  $schema?: string;
  schemaVersion: 1;
  report: Report;
  template?: string;
  tokens?: TokenDocument;
}
