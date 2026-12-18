// The flow diagram for phones: the parts of the wide one (flow.ts) from top to bottom, what you
// send, your server with Pagestone, and the PDF. 360 wide, so its text stays above 12 px on a
// phone of 375 px, where the wide one would shrink it to about 5 px.
import type { DocImage } from "../doc-images.ts";
import {
  FLOW_TITLE,
  inputs,
  INPUTS_HEIGHT,
  output,
  PDF,
  server,
  SERVER_HEIGHT,
} from "./flow-parts.ts";
import type { Palette } from "./palette.ts";
import { arrowDown, heading } from "./parts.ts";

const WIDTH = 360;
const INPUTS = { x: 14, y: 34, width: WIDTH - 28, height: INPUTS_HEIGHT };
const SERVER = {
  x: 14,
  y: INPUTS.y + INPUTS_HEIGHT + 60,
  width: WIDTH - 28,
  height: SERVER_HEIGHT,
};
const PDF_TOP = SERVER.y + SERVER_HEIGHT + 80;
const PDF_X = 40;
const MIDDLE = WIDTH / 2;

function draw(c: Palette): string[] {
  const sent = inputs(INPUTS, c);
  return [
    heading("What you send", INPUTS.x, 22, c),
    ...sent.svg,
    ...arrowDown(MIDDLE, INPUTS.y + INPUTS_HEIGHT + 8, SERVER.y - 22, c),
    heading("On your server", SERVER.x, SERVER.y - 10, c),
    ...server(SERVER, c).svg,
    ...arrowDown(MIDDLE, SERVER.y + SERVER_HEIGHT + 8, PDF_TOP - 38, c),
    heading("What you get", SERVER.x, PDF_TOP - 12, c),
    ...output(PDF_X, PDF_TOP, c, true),
  ];
}

export const flowNarrow: DocImage = {
  name: "flow-narrow",
  width: WIDTH,
  height: Math.ceil(PDF_TOP + PDF.height + 16),
  title: FLOW_TITLE,
  draw: (c) => draw(c).join("\n"),
};
