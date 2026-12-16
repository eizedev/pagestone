// The flow diagram of the README and the docs start page: senders make one call with data, text,
// a report schema and design tokens; the engine lays out the report and a sandboxed Chromium
// prints it; the PDF goes back to the sender. Columns from left to right, the way back below.
import type { DocImage } from "../doc-images.ts";
import type { Palette } from "./palette.ts";
import { closed, head, path, polygon, rect, stroke, text } from "./svg.ts";

const TOP = 40;
const BOTTOM = 300;
const MIDDLE = (TOP + BOTTOM) / 2;
const TITLE = 16;
const SUB = 13.5;

// the way back runs up a rail left of the senders and into each of them
const RAIL = 10;
const SENDERS = { x: 27, width: 168, height: 76, gap: 16 };
const CALL = { x: 244, width: 200 };
const ENGINE = { x: 484, width: 220 };
const SANDBOX = { x: 500, y: 176, width: 188, height: 108 };
// the PDF beside the middle of the sandbox, so the arrow from it runs straight
const PDF = { x: 750, y: SANDBOX.y + SANDBOX.height / 2 - 56, width: 88, height: 112, fold: 22 };
const BACK = 344;

/** A column's heading above its boxes. */
function heading(s: string, x: number, c: Palette): string {
  return text(s, { x, y: 22, size: 13, weight: 600, fill: c.sub });
}

/** A box's two lines: a title and a quieter line below it. */
function lines(title: string, sub: string, x: number, y: number, c: Palette): string {
  return (
    text(title, { x, y, size: TITLE, weight: 600, fill: c.text }) +
    text(sub, { x, y: y + 21, size: SUB, fill: c.sub })
  );
}

/** The senders: title and how they call. */
const SENDER_LIST: readonly (readonly [string, string])[] = [
  ["Scripts", "command line or REST"],
  ["Applications", "REST"],
  ["AI clients", "an LLM over MCP"],
];

/** The vertical middle of the sender box number `i`. */
function senderMiddle(i: number): number {
  return TOP + i * (SENDERS.height + SENDERS.gap) + SENDERS.height / 2;
}

/** Scripts, applications and AI clients, each with an arrow into the one call. */
function senders(c: Palette): string[] {
  const joint = CALL.x - 22;
  return [
    heading("Senders", SENDERS.x, c),
    ...SENDER_LIST.flatMap(([title, sub], i) => {
      const middle = senderMiddle(i);
      const y = middle - SENDERS.height / 2;
      const right = SENDERS.x + SENDERS.width;
      return [
        rect({ ...SENDERS, y, radius: 10, fill: c.bg, stroke: c.line }),
        lines(title, sub, SENDERS.x + 16, y + 33, c),
        stroke(
          middle === MIDDLE
            ? path`M${right} ${middle} H${joint}`
            : path`M${right} ${middle} C${right + 15} ${middle} ${joint - 12} ${MIDDLE} ${joint} ${MIDDLE}`,
          c.sub,
        ),
      ];
    }),
    stroke(path`M${joint} ${MIDDLE} H${CALL.x - 4}`, c.sub),
    head(CALL.x - 2, MIDDLE, "right", c.sub),
  ];
}

/** The one call: data and text, the report schema and the design tokens. */
function call(c: Palette): string[] {
  const rows: [string, string, string][] = [
    ["Data", "JSON or CSV", c.green],
    ["Text", "Markdown or HTML", c.green],
    ["Report schema", "which blocks go where", c.blue],
    ["Design tokens", "how it looks", c.yellow],
  ];
  const pad = 10;
  const gap = 8;
  const height = (BOTTOM - TOP - 2 * pad - 3 * gap) / 4;
  return [
    heading("One call", CALL.x, c),
    rect({ ...CALL, y: TOP, height: BOTTOM - TOP, radius: 10, fill: c.bg, stroke: c.line }),
    ...rows.flatMap(([title, sub, colour], i) => {
      const y = TOP + pad + i * (height + gap);
      return [
        rect({ x: CALL.x + pad, y, width: 6, height, radius: 3, fill: colour }),
        lines(title, sub, CALL.x + pad + 18, y + 23, c),
      ];
    }),
    stroke(path`M${CALL.x + CALL.width} ${MIDDLE} H${ENGINE.x - 4}`, c.sub),
    head(ENGINE.x - 2, MIDDLE, "right", c.sub),
  ];
}

/** The engine, with the sandboxed Chromium that prints inside it. */
function engine(c: Palette): string[] {
  const x = SANDBOX.x + SANDBOX.width / 2;
  return [
    heading("Pagestone", ENGINE.x, c),
    rect({
      ...ENGINE,
      y: TOP,
      height: BOTTOM - TOP,
      radius: 12,
      fill: c.bg,
      stroke: c.blue,
      strokeWidth: 2,
    }),
    text("Engine", { x: ENGINE.x + 16, y: TOP + 33, size: TITLE, weight: 600, fill: c.text }),
    text("lays out the blocks", { x: ENGINE.x + 16, y: TOP + 54, size: SUB, fill: c.sub }),
    text("draws charts and diagrams", { x: ENGINE.x + 16, y: TOP + 74, size: SUB, fill: c.sub }),
    stroke(path`M${x} ${TOP + 86} V${SANDBOX.y - 4}`, c.sub),
    head(x, SANDBOX.y - 2, "down", c.sub),
    rect({ ...SANDBOX, radius: 8, stroke: c.sub, dash: "5 4" }),
    lines("Chromium", "headless, sandboxed", SANDBOX.x + 16, SANDBOX.y + 34, c),
    text("prints the PDF", { x: SANDBOX.x + 16, y: SANDBOX.y + 75, size: SUB, fill: c.sub }),
  ];
}

/** The finished PDF in the style of the Pagestone icon, with the arrow from the sandbox. */
function pdf(c: Palette): string[] {
  const { x, y, width: w, height: h, fold } = PDF;
  const light = c.name === "light";
  const outline: [number, number][] = [
    [x, y],
    [x + w - fold, y],
    [x + w, y + fold],
    [x + w, y + h],
    [x, y + h],
  ];
  const from = SANDBOX.x + SANDBOX.width;
  const middle = y + h / 2;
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
    heading("Branded PDF", x, c),
    stroke(path`M${from} ${middle} H${x - 6}`, c.sub),
    head(x - 4, middle, "right", c.sub),
    polygon(outline, light ? c.bg : c.text),
    light ? stroke(closed(outline), c.text) : "",
    polygon(
      [
        [x + w - fold, y],
        [x + w - fold, y + fold],
        [x + w, y + fold],
      ],
      light ? c.text : c.sub,
    ),
    rect({ x: x + 14, y: y + 16, width: 36, height: 7, radius: 2, fill: c.blue }),
    ...bars,
    rect({ x: x + 14, y: y + h - 24, width: w - 28, height: 10, radius: 3, fill: c.yellow }),
  ];
}

/** The way back from the PDF to every sender. */
function wayBack(c: Palette): string[] {
  const { x, y, width: w, height: h } = PDF;
  const centre = x + w / 2;
  return [
    stroke(path`M${centre} ${y + h + 8} V${BACK} H${RAIL} V${senderMiddle(0)}`, c.sub),
    ...SENDER_LIST.flatMap((_, i) => [
      stroke(path`M${RAIL} ${senderMiddle(i)} H${SENDERS.x - 6}`, c.sub),
      head(SENDERS.x - 2, senderMiddle(i), "right", c.sub),
    ]),
    text("The PDF goes back to the sender that made the call", {
      x: (SENDERS.x + centre) / 2,
      y: BACK + 22,
      size: SUB,
      fill: c.sub,
      anchor: "middle",
    }),
  ];
}

export const flow: DocImage = {
  name: "flow",
  width: 866,
  height: 380,
  title:
    "Scripts, applications and AI clients send data, text, a report schema and design tokens in " +
    "one call; the engine lays out the report, a sandboxed Chromium prints it, and the PDF comes back.",
  draw: (c) =>
    [...senders(c), ...call(c), ...engine(c), ...pdf(c), ...wayBack(c)].filter(Boolean).join("\n"),
};
