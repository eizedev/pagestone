// What the tests of turned sections share: sections that ask for a page, and a wide design.
import type { Block, Report, TokenDocument } from "../../../src/engine/index.ts";

export type Section = Report["sections"][number];

export const text = (content: string): Block => ({ type: "text", format: "markdown", content });
export const upright = (title: string, ...blocks: Block[]): Section => ({ title, blocks });
export const landscape = (title: string, ...blocks: Block[]): Section => ({
  title,
  orientation: "landscape",
  blocks,
});

export const mm = (value: number) => ({
  $type: "dimension" as const,
  $value: { value, unit: "mm" as const },
});
/** A design whose own page is wider than it is high. */
export const WIDE_DESIGN = {
  schemaVersion: 1,
  tokens: { page: { width: mm(297), height: mm(210) } },
} as unknown as TokenDocument;
