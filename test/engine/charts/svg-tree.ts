// Reads a chart's SVG back as the print page's HTML parser does (parse5 follows the HTML standard's
// parser, as Chromium and jsdom do), for tests that check what the SVG holds.
import assert from "node:assert/strict";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

type Node = DefaultTreeAdapterTypes.ChildNode;

export interface SvgElement {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  /** The element's own text, without that of its children. */
  readonly text: string;
  /** Inside a clipPath: a shape that cuts, never painted. */
  readonly clip: boolean;
}

/** Every element of the SVG, in document order. */
export function elements(svg: string): SvgElement[] {
  const found: SvgElement[] = [];
  const visit = (nodes: Node[], clip: boolean): void => {
    for (const node of nodes) {
      if (!("tagName" in node)) continue;
      const text = node.childNodes.map((child) => ("value" in child ? child.value : "")).join("");
      const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
      found.push({ tag: node.tagName, attrs, text, clip });
      visit(node.childNodes, clip || node.tagName === "clipPath");
    }
  };
  visit(parseFragment(svg).childNodes, false);
  return found;
}

/** The texts the chart prints, one per text element. */
export function texts(svg: string): string[] {
  return elements(svg)
    .filter((element) => element.tag === "text" || element.tag === "tspan")
    .map((element) => element.text);
}

/** Where `text` prints, read from the markup ECharts writes: its anchor point and its anchor. */
export function place(svg: string, text: string) {
  const found = new RegExp(
    `<text[^>]*text-anchor="(\\w+)"[^>]*?(?:y="(-?[\\d.]+)")?[^>]*translate\\(([\\d.]+) ([\\d.]+)\\)[^>]*>${text.replaceAll(/[$().*+?[\]\\^{|}]/g, "\\$&")}<`,
  ).exec(svg);
  assert.ok(found, `${text} prints`);
  const [, anchor, dy, x, y] = found;
  return { anchor, x: Number(x), y: Number(y) + Number(dy ?? 0) };
}
