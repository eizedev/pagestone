// The flow diagram for phones: the parts of the wide one (flow.ts) from top to bottom, senders,
// the one call, the engine with its sandboxed Chromium, and the PDF, with the way back up a rail on
// the left. 360 wide, so its second lines stay above 12 px on a phone of 375 px, where the wide one
// shrinks them to about 5 px.
import type { DocImage } from "../doc-images.ts";
import {
  box,
  callRows,
  engineWithSandbox,
  FLOW_TITLE,
  heading,
  intoSenders,
  lines,
  pdfIcon,
  SENDER_LIST,
  SUB,
} from "./flow-parts.ts";
import type { Palette } from "./palette.ts";
import { head, path, stroke, text } from "./svg.ts";

const WIDTH = 360;
// the way back runs up this rail and into each sender
const RAIL = 14;
// every box starts right of the rail; the senders leave room for the arrows into the call
const LEFT = 38;
const RIGHT = WIDTH - 14;
// the senders from the top, one every STEP
const SENDERS = { y: 34, width: 250, height: 58 };
const STEP = 68;
const JOINT = LEFT + SENDERS.width + 24;
const CALL = { x: LEFT, y: 270, width: RIGHT - LEFT, height: 220 };
const ENGINE = { x: LEFT, y: 534, width: RIGHT - LEFT, height: 228 };
const SANDBOX = { x: LEFT + 16, y: ENGINE.y + 104, width: RIGHT - LEFT - 32, height: 108 };
const PDF = { x: LEFT + 100, y: ENGINE.y + ENGINE.height + 40, width: 88, height: 112, fold: 22 };
const MIDDLE = (RIGHT + LEFT) / 2;

/** The top of the sender box number `i`, and its vertical middle. */
const senderTop = (i: number): number => SENDERS.y + i * STEP;
const senderMiddle = (i: number): number => senderTop(i) + SENDERS.height / 2;

/** Scripts, applications and AI clients, each with an arrow into the one call below. */
function senders(c: Palette): string[] {
  const right = LEFT + SENDERS.width;
  return [
    heading("Senders", LEFT, 22, c),
    ...SENDER_LIST.flatMap(([title, sub], i) => [
      box({ ...SENDERS, x: LEFT, y: senderTop(i) }, c),
      lines(title, sub, LEFT + 14, senderTop(i) + 24, c),
      stroke(path`M${right} ${senderMiddle(i)} H${JOINT}`, c.sub),
    ]),
    stroke(path`M${JOINT} ${senderMiddle(0)} V${CALL.y - 4}`, c.sub),
    head(JOINT, CALL.y - 2, "down", c.sub),
  ];
}

/** The one call, with the arrow into the engine. */
function call(c: Palette): string[] {
  const bottom = CALL.y + CALL.height;
  return [
    heading("One call", LEFT, CALL.y - 12, c),
    box(CALL, c),
    ...callRows(CALL, c),
    stroke(path`M${MIDDLE} ${bottom} V${ENGINE.y - 4}`, c.sub),
    head(MIDDLE, ENGINE.y - 2, "down", c.sub),
  ];
}

/** The engine, with the sandboxed Chromium inside it. */
function engine(c: Palette): string[] {
  return [
    heading("Pagestone", LEFT, ENGINE.y - 12, c),
    ...engineWithSandbox(ENGINE, ENGINE.y + 30, SANDBOX, c),
  ];
}

/** The PDF below the engine, the arrow from the sandbox, and the way back to every sender. */
function pdf(c: Palette): string[] {
  const middle = PDF.y + PDF.height / 2;
  const centre = PDF.x + PDF.width / 2;
  const label = PDF.x + PDF.width + 14;
  return [
    stroke(path`M${centre} ${SANDBOX.y + SANDBOX.height} V${PDF.y - 6}`, c.sub),
    head(centre, PDF.y - 4, "down", c.sub),
    ...pdfIcon(PDF, c),
    heading("Branded PDF", label, middle - 22, c),
    text("goes back to the", { x: label, y: middle, size: SUB, fill: c.sub }),
    text("sender that made", { x: label, y: middle + 18, size: SUB, fill: c.sub }),
    text("the call", { x: label, y: middle + 36, size: SUB, fill: c.sub }),
    stroke(path`M${PDF.x - 8} ${middle} H${RAIL} V${senderMiddle(0)}`, c.sub),
    ...intoSenders(
      RAIL,
      LEFT,
      SENDER_LIST.map((_, i) => senderMiddle(i)),
      c,
    ),
  ];
}

export const flowNarrow: DocImage = {
  name: "flow-narrow",
  width: WIDTH,
  height: PDF.y + PDF.height + 20,
  title: FLOW_TITLE,
  draw: (c) => [...senders(c), ...call(c), ...engine(c), ...pdf(c)].filter(Boolean).join("\n"),
};
