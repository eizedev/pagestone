// What the page images say: a callout for each part of the illustrated page (page-parts.ts) with
// where it comes from and the blocks that print it, the images' title, and the excerpt of a report.
// The formats and chart types come from the schemas (formats.ts); a test checks that every block
// named here is a block of the report schema.
import { CHARTS, DATA, DIAGRAMS, either, PICTURES, TEXT } from "./formats.ts";

/** The parts of the illustrated page a callout can point at. */
export type Part = "design" | "text" | "pictures" | "figures" | "tables" | "charts" | "diagrams";

export interface Callout {
  part: Part;
  /** The side of the page the label stands on in the wide image. */
  side: "left" | "right";
  title: string;
  /** Quieter lines below the title: where the part comes from. */
  sub: readonly string[];
  /** The block types that print this part. */
  blocks: readonly string[];
}

const FROM_DATA = `from ${either(DATA)} data`;

/**
 * The design, labelled over the whole page: it is no part of the page but how every part looks.
 * The colours come from the design tokens and the layout from the template; the operator's logo
 * shows only on a cover (docs/reference/branding.md), so the label says so.
 */
export const DESIGN = {
  title: "Your colours and layout",
  sub: "on every page; your logo on the cover",
};

/** The callouts, left side first, each from top to bottom as on the page. */
export const CALLOUTS: readonly Callout[] = [
  { part: "text", side: "left", title: "Text", sub: [`from ${either(TEXT)}`], blocks: ["text"] },
  {
    part: "tables",
    side: "left",
    title: "Tables and pivots",
    sub: [FROM_DATA],
    blocks: ["table", "pivot"],
  },
  {
    part: "charts",
    side: "left",
    title: "Charts",
    sub: [CHARTS.join(", "), FROM_DATA],
    blocks: ["chart"],
  },
  {
    part: "pictures",
    side: "right",
    title: "Pictures",
    sub: [`${either(PICTURES)},`, "sent in the report"],
    blocks: ["image", "svg"],
  },
  {
    part: "figures",
    side: "right",
    title: "Key figures",
    sub: ["a value you send,", "with an optional target"],
    blocks: ["kpi"],
  },
  {
    part: "diagrams",
    side: "right",
    title: "Diagrams",
    sub: [`drawn from ${either(DIAGRAMS)}`],
    blocks: ["diagram"],
  },
];

/** The SVG title of both page images and the alt text where they are shown. */
export const PAGE_TITLE =
  "A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from " +
  "the design tokens and the template, are on every page, and your logo on the cover. " +
  `Text is ${either(TEXT)}. Tables, pivots and charts read ` +
  `${either(DATA)} data. Key figures, pictures in ${either(PICTURES)} and ${either(DIAGRAMS)} ` +
  "diagrams are sent in the report.";

/** An excerpt of the report behind the page, marked as one by its `...`, in the order of the page. */
export const EXCERPT_LABEL = "In the report, the content is made of blocks:";
export const EXCERPT = [
  '{ "type": "text", ... },',
  '{ "type": "image", ... },',
  '{ "type": "svg", ... },',
  '{ "type": "kpi", ... },',
  '{ "type": "table", ... },',
  '{ "type": "chart", ... },',
  '{ "type": "diagram", ... }',
];
