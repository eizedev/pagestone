// The parts both flow diagrams draw: the wide one, with columns from left to right, and the narrow
// one for phones, from top to bottom. Each part is drawn at the position it is given, so the two
// layouts differ only in where the parts go and how the arrows run between them.
import type { Palette } from "./palette.ts";
import { closed, head, path, polygon, rect, stroke, text } from "./svg.ts";

/** The text sizes: a box's title and its quieter second line. */
export const TITLE = 16;
export const SUB = 13.5;

/** One sentence for both diagrams: their SVG title and the alt text where they are shown. */
export const FLOW_TITLE =
  "Scripts, applications and AI clients send data, text, a report schema and design tokens in " +
  "one call; the engine lays out the report, a sandboxed Chromium prints it, and the PDF comes back.";

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A box: a sender or the one call. */
export function box(area: Area, c: Palette): string {
  return rect({ ...area, radius: 10, fill: c.bg, stroke: c.line });
}

/** The arrows of the way back from a rail at `rail` into the boxes whose left edge is `left`. */
export function intoSenders(rail: number, left: number, middles: number[], c: Palette): string[] {
  return middles.flatMap((middle) => [
    stroke(path`M${rail} ${middle} H${left - 6}`, c.sub),
    head(left - 2, middle, "right", c.sub),
  ]);
}

/** A part's heading above its boxes. */
export function heading(s: string, x: number, y: number, c: Palette): string {
  return text(s, { x, y, size: 13, weight: 600, fill: c.sub });
}

/** A box's two lines: a title and a quieter line below it; `anchor` aligns both. */
export function lines(
  title: string,
  sub: string,
  x: number,
  y: number,
  c: Palette,
  anchor?: "start" | "middle" | "end",
): string {
  const align = anchor === undefined ? {} : { anchor };
  return (
    text(title, { x, y, size: TITLE, weight: 600, fill: c.text, ...align }) +
    text(sub, { x, y: y + 21, size: SUB, fill: c.sub, ...align })
  );
}

/** The senders: title and how they call. */
export const SENDER_LIST: readonly (readonly [string, string])[] = [
  ["Scripts", "command line or REST"],
  ["Applications", "REST"],
  ["AI clients", "an LLM over MCP"],
];

/** The four rows of the one call inside its box: data and text, the schema and the tokens. */
export function callRows(box: Area, c: Palette): string[] {
  const rows: [string, string, string][] = [
    ["Data", "JSON or CSV", c.green],
    ["Text", "Markdown or HTML", c.green],
    ["Report schema", "which blocks go where", c.blue],
    ["Design tokens", "how it looks", c.yellow],
  ];
  const pad = 10;
  const gap = 8;
  const height = (box.height - 2 * pad - 3 * gap) / 4;
  return rows.flatMap(([title, sub, colour], i) => {
    const y = box.y + pad + i * (height + gap);
    return [
      rect({ x: box.x + pad, y, width: 6, height, radius: 3, fill: colour }),
      lines(title, sub, box.x + pad + 18, y + 23, c),
    ];
  });
}

/**
 * The engine: its box, its three lines from the baseline `top`, and the arrow down into the
 * sandbox with the Chromium that prints in it.
 */
export function engineWithSandbox(engine: Area, top: number, sandbox: Area, c: Palette): string[] {
  const x = engine.x + 16;
  const middle = sandbox.x + sandbox.width / 2;
  return [
    rect({ ...engine, radius: 12, fill: c.bg, stroke: c.blue, strokeWidth: 2 }),
    text("Engine", { x, y: top, size: TITLE, weight: 600, fill: c.text }),
    text("lays out the blocks", { x, y: top + 21, size: SUB, fill: c.sub }),
    text("draws charts and diagrams", { x, y: top + 41, size: SUB, fill: c.sub }),
    stroke(path`M${middle} ${top + 53} V${sandbox.y - 4}`, c.sub),
    head(middle, sandbox.y - 2, "down", c.sub),
    rect({ ...sandbox, radius: 8, stroke: c.sub, dash: "5 4" }),
    lines("Chromium", "headless, sandboxed", sandbox.x + 16, sandbox.y + 34, c),
    text("prints the PDF", { x: sandbox.x + 16, y: sandbox.y + 75, size: SUB, fill: c.sub }),
  ];
}

type Point = [number, number];

/** A sheet of paper with its top right corner folded: its outline and the folded corner. */
export function sheet(box: Area & { fold: number }): { outline: Point[]; corner: Point[] } {
  const { x, y, width: w, height: h, fold } = box;
  return {
    outline: [
      [x, y],
      [x + w - fold, y],
      [x + w, y + fold],
      [x + w, y + h],
      [x, y + h],
    ],
    corner: [
      [x + w - fold, y],
      [x + w - fold, y + fold],
      [x + w, y + fold],
    ],
  };
}

/** The finished PDF in the style of the Pagestone icon. */
export function pdfIcon(box: Area & { fold: number }, c: Palette): string[] {
  const { x, y, width: w, height: h } = box;
  const light = c.name === "light";
  const { outline, corner } = sheet(box);
  const bars = [0.45, 0.75, 0.55, 0.95].map((v, i) =>
    rect({
      x: x + 14 + i * 16,
      y: y + 76 - 38 * v,
      width: 10,
      height: 38 * v,
      radius: 2,
      fill: c.green,
    }),
  );
  return [
    polygon(outline, light ? c.bg : c.text),
    light ? stroke(closed(outline), c.text) : "",
    polygon(corner, light ? c.text : c.sub),
    rect({ x: x + 14, y: y + 16, width: 36, height: 7, radius: 2, fill: c.blue }),
    ...bars,
    rect({ x: x + 14, y: y + h - 24, width: w - 28, height: 10, radius: 3, fill: c.yellow }),
  ];
}
