// What the overview images say Pagestone takes and draws, read from the schemas: the formats of data
// sets, text and pictures, the chart types and the diagram languages. When a schema gains a format,
// the images list it after `npm run images`, and the drift test fails until they are drawn again.
// A new value without a name here stops the drawing, so no image shows a raw schema value.
import { CHART_TYPES } from "../../src/engine/charts/spec.ts";
import { diagram } from "../../src/engine/schema/blocks/diagram.ts";
import { image, svg } from "../../src/engine/schema/blocks/image.ts";
import { textBlock } from "../../src/engine/schema/blocks/text.ts";
import { dataSet } from "../../src/engine/schema/data.ts";

/** How each schema value is written for readers. */
const NAMES: Readonly<Record<string, string>> = {
  json: "JSON",
  csv: "CSV",
  markdown: "Markdown",
  html: "HTML",
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  svg: "SVG",
  mermaid: "Mermaid",
};

function named(values: readonly string[]): string[] {
  return values.map((value) => {
    const name = NAMES[value];
    if (name === undefined) throw new Error(`doc images: no name for "${value}" in formats.ts`);
    return name;
  });
}

/** The formats of a data set: JSON, CSV. */
export const DATA = named(dataSet.properties.format.enum);
/** The formats of a text block: Markdown, HTML. */
export const TEXT = named(textBlock.properties.format.enum);
/** The pictures: an image block's formats, and SVG, which a block of its own takes. */
export const PICTURES = named([...image.properties.mediaType.enum, svg.properties.type.const]);
/** The chart types, as the chart block names them: line, bar, ... */
export const CHARTS: readonly string[] = CHART_TYPES;
/** The languages of a diagram block: Mermaid. */
export const DIAGRAMS = named(diagram.properties.format.enum);

/** A list in words: "a", "a or b", "a, b or c". */
export function either(items: readonly string[], word = "or"): string {
  return items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1] ?? ""}`;
}
