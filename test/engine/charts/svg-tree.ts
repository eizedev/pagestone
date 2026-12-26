// Reads a chart's SVG back as the print page's HTML parser does (parse5 follows the HTML standard's
// parser, as Chromium and jsdom do), for tests that check what the SVG holds
// and where its texts stand.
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

/** Where `text` prints: its anchor point and its anchor. */
export function place(svg: string, text: string) {
  const found = elements(svg).find((element) => element.tag === "text" && element.text === text);
  assert.ok(found, `${text} prints`);
  const { "text-anchor": anchor, transform = "", y = "0" } = found.attrs;
  const moved = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(transform);
  assert.ok(moved, `${text} is placed by a translation`);
  return { anchor, x: Number(moved[1]), y: Number(moved[2]) + Number(y) };
}
