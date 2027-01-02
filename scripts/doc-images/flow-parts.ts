// The parts of the flow diagram, which both its layouts draw: the wide one (flow.ts), from left to
// right, and the narrow one for phones (flow-narrow.ts), from top to bottom. What you send, the
// operator's server with Pagestone in it, and the branded PDF, which is the page of the page image
// (page-parts.ts) drawn small.
import { DATA, either, PICTURES, TEXT } from "./formats.ts";
import { page, PAGE } from "./page-parts.ts";
import type { Palette } from "./palette.ts";
import {
  card,
  code,
  codeHeight,
  engineBox,
  frame,
  LINE,
  lines,
  logo,
  pills,
  SUB,
  TITLE,
  type Area,
} from "./parts.ts";
import { circle, path, stroke, text } from "./svg.ts";

/** A whole report in JSON, valid against the report schema (a test checks it). */
export const SNIPPET = [
  '{ "schemaVersion": 1,',
  '  "sections": [{ "blocks": [',
  '    { "type": "table",',
  '      "data": "sales" }',
  "  ] }] }",
];

/** How a call reaches Pagestone. */
const CALLS = ["REST", "command line", "MCP"];

/** What the operator's server promises, below the engine. */
const POINTS = [
  "container image or npm package",
  "no telemetry, no download without consent",
  "open source, MIT licence",
];
const POINT = 28;

/** The SVG title of both layouts and the alt text where they are shown. */
export const FLOW_TITLE =
  `You send your content (data in ${either(DATA)}, text in ${either(TEXT)}, pictures in ` +
  `${either(PICTURES)}), a description of the report in JSON and, if you like, your design ` +
  "(one of the operator's templates with your colours, logo and layout, picked by name, or " +
  "colours and fonts sent with the request). " +
  `On your server (${POINTS.join("; ")}), Pagestone takes the call by ${either(CALLS)}, lays ` +
  "out the pages, draws the charts and diagrams and prints a branded PDF.";

const CONTENT = 150;
const DESCRIPTION = 62 + codeHeight(SNIPPET.length) + 14;
const DESIGN = 90;
const GAP = 14;

/** The height of the three cards of what you send, one above the other. */
export const INPUTS_HEIGHT = CONTENT + DESCRIPTION + DESIGN + 2 * GAP;

/** The three cards of what you send, from (x, y); returns them and the middle of each card. */
export function inputs(area: Area, c: Palette): { svg: string[]; middles: number[] } {
  const { x, y, width } = area;
  const rows = [
    ["Data", DATA],
    ["Text", TEXT],
    ["Pictures", PICTURES],
  ] as const;
  const description = y + CONTENT + GAP;
  const design = description + DESCRIPTION + GAP;
  const codeArea = {
    x: x + 30,
    y: description + 62,
    width: width - 44,
    height: codeHeight(SNIPPET.length),
  };
  return {
    svg: [
      ...card({ x, y, width, height: CONTENT }, c.green, c),
      text("Your content", { x: x + 30, y: y + 30, size: TITLE, weight: 600, fill: c.text }),
      ...rows.flatMap(([name, words], i) => [
        text(name, { x: x + 30, y: y + 63 + i * 32, size: SUB, fill: c.sub }),
        ...pills(words, x + 106, y + 46 + i * 32, c, c.green),
      ]),
      ...card({ x, y: description, width, height: DESCRIPTION }, c.blue, c),
      ...lines("A description", ["which block goes where, in JSON"], x + 30, description + 30, c),
      ...code(SNIPPET, codeArea, c),
      ...card({ x, y: design, width, height: DESIGN }, c.yellow, c, true),
      text("Your design", { x: x + 30, y: design + 30, size: TITLE, weight: 600, fill: c.text }),
      ...pills(["optional"], x + 140, design + 13, c),
      ...["your colours and layout;", "without them, the built-in look"].map((row, i) =>
        text(row, { x: x + 30, y: design + 53 + i * LINE, size: SUB, fill: c.sub }),
      ),
    ],
    middles: [y + CONTENT / 2, description + DESCRIPTION / 2, design + DESIGN / 2],
  };
}

const ENGINE = 200;

/** The height of the server's frame: its label, the engine and the room for its points. */
export const SERVER_HEIGHT = 44 + ENGINE + POINTS.length * POINT + 10;

/** The operator's server: a frame with how calls come in, Pagestone, and what it promises. */
export function server(area: Area, c: Palette): { svg: string[]; middle: number; right: number } {
  const engine = { x: area.x + 20, y: area.y + 44, width: area.width - 40, height: ENGINE };
  const centre = engine.x + engine.width / 2;
  return {
    svg: [
      frame(area, c),
      text(`by ${either(CALLS)}`, {
        x: area.x + 14,
        y: area.y + 26,
        size: 12.5,
        fill: c.sub,
      }),
      engineBox(engine, c),
      logo({ x: centre - 32, y: engine.y + 20, width: 64, height: 64 }),
      ...lines(
        "Pagestone",
        ["lays out the pages,", "draws charts and diagrams,", "prints the PDF"],
        centre,
        engine.y + 110,
        c,
        "middle",
      ),
      ...POINTS.flatMap((point, i) => {
        const y = engine.y + engine.height + POINT + i * POINT;
        return [
          circle(engine.x + 8, y - 5, 4, c.green),
          text(point, { x: engine.x + 22, y, size: SUB, fill: c.text }),
        ];
      }),
    ],
    middle: engine.y + engine.height / 2,
    right: engine.x + engine.width,
  };
}

/** The width of the PDF and its height, in the page's proportions. */
export const PDF = { width: 110, height: (110 * PAGE.height) / PAGE.width };

/** The branded PDF from (x, y), with its label below it or, `beside`, to its right. */
export function output(x: number, y: number, c: Palette, beside = false): string[] {
  const label = beside
    ? { x: x + PDF.width + 16, y: y + PDF.height / 2 - 10, anchor: undefined }
    : { x: x + PDF.width / 2, y: y + PDF.height + 26, anchor: "middle" as const };
  return [
    ...page({ x, y, ...PDF }, c),
    ...lines(
      "Branded PDF",
      ["in your colours,", "one page or many"],
      label.x,
      label.y,
      c,
      label.anchor,
    ),
  ];
}

/** Curves from the right edges of the cards at `from` into one point at (to, y). */
export function join(
  from: number,
  middles: readonly number[],
  to: number,
  y: number,
  c: Palette,
): string[] {
  return middles.map((m) =>
    stroke(path`M${from} ${m} C${from + 24} ${m} ${to - 16} ${y} ${to} ${y}`, c.sub),
  );
}
