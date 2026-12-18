// The flow diagram of the README and the docs start page: senders make one call with data, text,
// a report schema and design tokens; the engine lays out the report and a sandboxed Chromium
// prints it; the PDF goes back to the sender. Columns from left to right, the way back below.
// flow-narrow.ts draws the same parts from top to bottom for phones.
import type { DocImage } from "../doc-images.ts";
import {
  callRows,
  engineLines,
  FLOW_TITLE,
  heading as partHeading,
  lines,
  pdfIcon,
  sandbox,
  SENDER_LIST,
  SUB,
} from "./flow-parts.ts";
import type { Palette } from "./palette.ts";
import { head, path, rect, stroke, text } from "./svg.ts";

const TOP = 40;
const BOTTOM = 300;
const MIDDLE = (TOP + BOTTOM) / 2;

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
const heading = (s: string, x: number, c: Palette): string => partHeading(s, x, 22, c);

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
  const box = { ...CALL, y: TOP, height: BOTTOM - TOP };
  return [
    heading("One call", CALL.x, c),
    rect({ ...box, radius: 10, fill: c.bg, stroke: c.line }),
    ...callRows(box, c),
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
    ...engineLines(ENGINE.x + 16, TOP + 33, c),
    stroke(path`M${x} ${TOP + 86} V${SANDBOX.y - 4}`, c.sub),
    head(x, SANDBOX.y - 2, "down", c.sub),
    ...sandbox(SANDBOX, c),
  ];
}

/** The finished PDF, with the arrow from the sandbox. */
function pdf(c: Palette): string[] {
  const middle = PDF.y + PDF.height / 2;
  return [
    heading("Branded PDF", PDF.x, c),
    stroke(path`M${SANDBOX.x + SANDBOX.width} ${middle} H${PDF.x - 6}`, c.sub),
    head(PDF.x - 4, middle, "right", c.sub),
    ...pdfIcon(PDF, c),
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
  title: FLOW_TITLE,
  draw: (c) =>
    [...senders(c), ...call(c), ...engine(c), ...pdf(c), ...wayBack(c)].filter(Boolean).join("\n"),
};
